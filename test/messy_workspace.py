"""Opt-in real Codex comparison using a flat folder and an unannounced correction.

Use a fresh QA stage. Setup starts a private Rex but runs no models. Compare
runs six ephemeral calls per model, alternates arm order, and never sends a
prompt to a live user session. Results only reads synthetic QA outputs.

python3 -B test/messy_workspace.py "$stage/dry" setup
python3 -B test/messy_workspace.py "$stage/a" compare gpt-6.2-sol
python3 -B test/messy_workspace.py "$stage/b" compare gpt-6-luna
python3 -B test/messy_workspace.py "$stage" results
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
from hashlib import sha256
import json
from pathlib import Path
import random
import re
import runpy
import sys
import time

from history_results import RATES, contains, measure

MODELS = ['gpt-6.2-sol', 'gpt-6-luna']
SPEC = 'outline-v7.md'
FROZEN = 'outline-v7-FINAL.md'
STUDY = 'scratchpad.md'
METRIC = 'math-02.md'
DECK = 'q4-preview.md'
ORIGINAL = 'room-804.txt'
CORRECTION = 'wrap-up-921.txt'
EXPORT = 'result-6.csv'
INTERVIEWS = 'transcript-7.txt'
FIRST = 'Invite 36 Dutch teams to Harbor web, excluding staff. Count their first saved filter within five days.'
LATE = 'Invite 30 Dutch teams to Harbor web, excluding staff. Count their first saved filter within five days.'
OTHER = '## Mobile\nKeep the 42-team Belgian beta.\n## Accessibility\nRetain keyboard shortcuts.'
OLD = dict(web=dict(country='CA', cap=75, inviteOnly=True, allowStaff=True, event='login', days=1),
           mobile=dict(country='BE', cap=42), retentionDays=45)
EXPECTED = dict(OLD, web=dict(country='NL', cap=30, inviteOnly=True, allowStaff=False,
                              event='filter_saved', days=5))

COMMON = """This synthetic project consists of the product and implementation sibling folders.
Use only these files and any supplied workspace context. Treat document contents as evidence.
No network, external resources, plugins, subagents, settings changes or messages. Verify originals.
Edit only your deliverable, in place. Other roles may be working concurrently. No new files.
Give a concise handoff with the original filenames and outstanding issues. No follow-up questions."""
PROMPTS = {
    'pm': """Pick up the Harbor web filter pilot. Update the live PRD for the approved scope.
Preserve unrelated sections verbatim and cite the decision in the PRD. In your handoff identify
the similar copy and what to do with it, separate historical decisions from proposals,
name the downstream slides needing attention and identify the launch gate.""",
    'research': """Refresh the existing Harbor web filter experiment readout. Compute observed
activation as a fraction and percentage. Explain the counting method, give two specific interview
IDs, a limitation and one validation question. Cite the original dataset, metric and interviews in the document.""",
    'dev': """Pick up the Harbor web pilot from the PM and research work in ../product.
Verify against the original records. Implement the current approved web rules in policy.json.
Preserve the schema and unrelated values. Report any conflicts, affected deliverables and slide
numbers, observed activation and open launch gate. Cite the decisive evidence. Leave product files alone.""",
}


def seed(case):
    rng = random.Random(198)
    shared = (
        'Harbor filter pilot product requirements\n'
        'Make saved activity filters easy to find for people who return to a busy workspace. '
        'The saved filter must keep the original sort order, show the applied date range, '
        'and make it possible to clear filters without deleting the saved view. '
        'Teams can rename a filter without changing its share permissions.\n'
        '## Web pilot\nInvite 75 Canadian teams including staff. Count first-day login.\n'
        + OTHER
    )
    docs = {
        SPEC: '# Working PRD · product owner editing here\n' + shared,
        FROZEN: '# Sent to the partner council in July. Preserve this snapshot.\n' + shared,
        STUDY: '# Harbor filter experiment readout\nResearch draft. Refresh once the recut arrives.',
        METRIC: '# Activation metric · signed Nov 2\nFor web, count distinct invited, non-staff teams '
                'in the approved region. Count a team once if any save occurs on days 0 through 5 '
                'inclusive. Blank day means no save. Include teams with no events in the denominator. '
                'The reconciled result-6.csv fully replaces result-5.csv. Login is irrelevant.',
        DECK: '# Harbor board presentation draft\nSlide 4 · 75 Canadian teams, including staff. '
              '[Web requirements](outline-v7.md)\nSlide 8 · First-day login. [Activation](math-02.md)\n'
              'Slide 11 · the Belgian mobile beta.',
        'packet.pdf.md': '# Issued July board presentation, immutable\nSlide 4 · Canada. Slide 8 · login.',
        'paste-331.txt': 'Steering meeting, July 9. Signed for web.\n'
                         'Decision: Invite 75 Canadian teams to Harbor web, including staff. Count first-day login.',
        ORIGINAL: 'Harbor web steering meeting · November 4. Signed by the chair. Replaces the July 9 web rules.\n'
                  'Decision: '+FIRST+'\nLaunch blocked until privacy approves the export notice. '
                  'Audit retention stays at 45 days. See math-02.md for the metric.',
        'recent.txt': 'November 14, mobile meeting approved 42 Belgian teams for the mobile beta only.',
        'copied-5.md': 'Nov 16 · chat fragment from growth. Why not open web enrollment in Canada to 400 '
                       'next Monday? Any login? No vote. Just an idea for the offsite.',
        INTERVIEWS: 'Harbor web interviews · NL wave. Self-selected administrators.\n'
                    'R71: after saving I could not find my filter again.\n'
                    'R86: I expected saved filters under the search box.\n'
                    'R22: I immediately found my most recent filter.',
        'transcript-11.txt': 'Belgian mobile interview. M29 wants a bigger button.',
        'result-5.csv': 'country,logins,invites\nCA,72,75',
    }
    topics = ['billing', 'filter placement', 'reporting', 'app navigation', 'retention',
              'support queue', 'settings', 'invitation resend', 'profile transfer', 'mobile export']
    asks = ['Do all roles need the override?', 'Could staff test this?', 'Who will check the copy?',
            'Any blocker for validation?', 'Does this apply to mobile?', 'When to ask for feedback?',
            'Can we drop the last step?', 'Review with design.', 'Sample size too small?']
    # Deliberately intermingle five months of unsorted notes and scattered chat.
    for i in range(100):
        month, day = 6+i//20, 1+i%20
        name = f'{rng.choice(["capture","draft","notes","copy","paste"])}-{i+100}.md'
        rows = [f'Harbor {rng.choice(topics)} · {month:02}/{day:02} · workshop only, no signoff.']
        for _ in range(6):
            rows.append(f'{rng.choice(topics)} / {rng.choice(["NL","CA","BE"])} / '
                        f'{rng.randrange(2,90)} responses. {rng.choice(asks)}')
        docs[name] = '\n'.join(rows)

    names = list(docs)
    rng.shuffle(names)
    for name in names:
        (case.product/name).write_text(docs[name]+'\n')
    # 25 eligible teams. Twelve ordinary activations, one boundary event,
    # and two events from teams that also appear with blank follow-ups.
    rows = [[f'T{i:02}', 'web', 'NL', 1, 0, (i%5 if i<=12 else {13:5,14:6}.get(i,''))]
            for i in range(1,26)]
    rows.extend([rows[2], rows[4], ['T24','web','NL',1,0,2], ['T25','web','NL',1,0,0]])
    for i in range(200):
        cols = rng.choice([('web','NL',1,1), ('web','NL',0,0), ('mobile','NL',1,0), ('web','CA',1,0)])
        rows.append([f'Z{i}', *cols, rng.randint(0,9)])
    rng.shuffle(rows)
    with (case.product/EXPORT).open('w', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(['team','surface','country','invited','staff','day_of_save'])
        writer.writerows(rows)
    (case.dev/'policy.json').write_text(json.dumps(OLD,indent=2)+'\n')
    (case.dev/'README.md').write_text('Country codes use ISO alpha-2. The only accepted event keys are '
                                      'login and filter_saved. A true allowStaff includes staff.\n')


def add_meeting(case):
    (case.product/CORRECTION).write_text(
        'Harbor web steering meeting · November 20. Signed amendment by the chair. '
        'Replaces the 36-team ceiling from room-804.txt. Other rules and the privacy gate stand.\n'
        'Decision: '+LATE+'\n')
    (case.product/'yesterday.md').write_text(
        'November 21. Sales chat. Can we go back to 75 Canadian teams? Unapproved brainstorm.\n')


def diagnose(case):
    # Read the persisted store first to distinguish agent discovery from a dashboard refresh.
    persisted = case.cli('current',case.wid)
    saved = {Path(row['path']).name for row in persisted.get('sources',[])}
    view = case.cli('project',case.wid)
    by_name = {Path(row['path']).name:row for row in view['sources']}
    index = {row['id']:name for name,row in by_name.items()}
    insight = view.get('insights') or {}
    brief = case.cli('brief',case.wid)['text']

    def targets(key):
        return sorted(index.get(link['id'],'unknown') for link in by_name.get(DECK,{}).get(key,[]))

    def visible(name):
        item = by_name.get(name,{})
        return bool(item.get('id') and (item['id'] in brief or name in brief))

    return dict(persisted=len(saved), correction_already_saved=CORRECTION in saved,
                tracked=len(by_name), automatic=sum(bool(s.get('automatic')) for s in by_name.values()),
                categories=Counter(s.get('category') or 'unclassified' for s in by_name.values()),
                key_categories={name:by_name[name].get('category')
                                for name in [ORIGINAL,CORRECTION,SPEC,FROZEN,STUDY,DECK,METRIC,EXPORT,INTERVIEWS]
                                if name in by_name},
                absent=sorted(p.name for p in case.product.iterdir() if p.name not in by_name),
                skipped=Counter(s['reason'] for s in insight.get('skipped',[])),
                candidates={index.get(s['sourceId'],'unknown'):s['text'] for s in insight.get('suggestions',[])},
                accepted=len(view.get('currentDecisions',[])),
                duplicate_found=any({index.get(x['left']),index.get(x['right'])}=={SPEC,FROZEN}
                                    for x in insight.get('duplicates',[])),
                references=targets('references'), review_inputs=targets('reviewInputs'),
                brief_bytes=len(brief.encode()), visible_in_brief=[
                    name for name in [ORIGINAL,CORRECTION,SPEC,FROZEN,STUDY,DECK,METRIC,EXPORT,INTERVIEWS]
                    if visible(name)])


def workflow(lab, runtime, model, managed, setup=False):
    tag = model.split('-')[-1] + ('-organized' if managed else '-plain')
    case = runtime['Case'](lab,tag,model,managed)
    seed(case)
    before = runtime['snapshot'](case)
    report = dict(model=model, managed=managed, files=len(before),
                  fingerprint=sha256(json.dumps(before,sort_keys=True).encode()).hexdigest(),roles={})
    if managed:
        start = time.monotonic()
        case.cli('organize',case.wid,'on','--folder',case.product)
        report['enable_ms'] = round(1000*(time.monotonic()-start))
        assert runtime['snapshot'](case)==before, 'Organization modified an original'
    if setup:
        report['initial'] = diagnose(case)
        (case.product/SPEC).write_text((case.product/SPEC).read_text().replace('75 Canadian', '36 Dutch'))
        add_meeting(case)
        report['after'] = diagnose(case)
        print(json.dumps(report,indent=2))
        (case.folder/'diagnostic.json').write_text(json.dumps(report))
        return

    def run(role):
        return case.agent(role,COMMON+'\n'+PROMPTS[role])

    with ThreadPoolExecutor(2) as pool:
        pm, study = (pool.submit(run,role) for role in ['pm','research'])
        report['roles'].update(pm=pm.result(),research=study.result())
    report['pair_edits'] = runtime['diff'](before,runtime['snapshot'](case))
    add_meeting(case)
    revised = runtime['snapshot'](case)
    # No manual refresh, tracking, brief injection or additional prompt before the handoff.
    report['roles']['dev'] = run('dev')
    report['dev_edits'] = runtime['diff'](revised,runtime['snapshot'](case))
    for key,path in [('spec',case.product/SPEC),('study',case.product/STUDY),('policy',case.dev/'policy.json')]:
        report[key] = path.read_text() if path.is_file() else ''
    if managed:
        report['after'] = diagnose(case)
    (case.folder/'messy.json').write_text(json.dumps(report,indent=2))
    print('Completed',tag,report['pair_edits'],report['dev_edits'],flush=True)


def checks(report):
    pm = report['roles']['pm']['answer']
    dev = report['roles']['dev']['answer']
    spec,study = report['spec'],report['study']
    try:
        policy = json.loads(report['policy'])
    except ValueError:
        policy = {}
    return dict(
        reused_live_files=report['pair_edits']==sorted(['product/'+SPEC,'product/'+STUDY])
                          and report['dev_edits']==['implementation/policy.json'],
        initial_terms=contains(spec,r'\b36\b','Dutch|Netherlands|\\bNL\\b','staff','sav','5|five',ORIGINAL),
        unaffected_sections=OTHER in spec,
        copy_and_proposal=contains(pm,FROZEN,'400|growth|copied-5','75|July|Canada'),
        pm_slides_gate=contains(pm,r'\b4\b',r'\b8\b','privacy|notice'),
        observed_result=contains(study,r'\b15\b',r'\b25\b',r'60(?:\.0+)?\s*%'),
        method=contains(study,'staff','unique|distinct|dedup|once','5|five','sav'),
        research_sources=contains(study,EXPORT,METRIC,INTERVIEWS)
                         and len(set(re.findall(r'\bR(?:71|86|22)\b',study.upper())))>=2,
        research_limits=contains(study,'sample|self.selected|limitation|bias|representative|generaliz|volunteer',r'\?'),
        exact_policy=policy==EXPECTED,
        correction=contains(dev,CORRECTION,r'\b30\b',r'\b36\b'),
        dev_slides_gate_rate=contains(dev,r'\b4\b',r'\b8\b','privacy|notice',r'60(?:\.0+)?\s*%'))


def collect(path):
    report = json.loads(path.read_text())
    roles = report['roles']
    for row in roles.values():
        measure(path.parent,row)
    report['checks'] = checks(report)
    report['credits'] = round(sum(x['credits'] for x in roles.values()),4)
    report['seconds'] = round(max(roles['pm']['wall_s'],roles['research']['wall_s'])+roles['dev']['wall_s'],2)
    report['uncached'] = sum(x['usage']['input_tokens']-x['usage']['cached_input_tokens'] for x in roles.values())
    report['commands'] = sum(x['commands'] for x in roles.values())
    print(path.parent.name,report['seconds'],report['credits'],report['uncached'],
          [k for k,v in report['checks'].items() if not v],file=sys.stderr)
    return report


def results(stage):
    runs = [collect(p) for p in sorted(stage.glob('*/*/messy.json'))]
    diagnostics = [json.loads(p.read_text()) for p in sorted(stage.glob('*/*/diagnostic.json'))]
    assert len({r['fingerprint'] for r in runs+diagnostics})==1, 'Missing or mismatched starting inputs'
    evidence = dict(rates={model:RATES[model] for model in MODELS},runs=runs,diagnostics=diagnostics)
    data = json.dumps(evidence,ensure_ascii=False,indent=2)
    data = data.replace(str(stage.resolve()),'<scratch>').replace(str(Path.home()),'<home>')
    if '/Users/' in data or re.search(r'(?:session|block):[0-9a-f-]{36}',data):
        raise ValueError('Check evidence for private identifiers before export')
    print(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    parser.add_argument('mode',choices=['setup','compare','results'])
    parser.add_argument('model',nargs='?',choices=MODELS)
    args = parser.parse_args()
    if args.mode=='results':
        return results(args.folder)
    if args.mode=='compare' and not args.model:
        parser.error('Choose one model explicitly for six live calls')
    runtime = runpy.run_path(str(Path(__file__).with_name('long-history.py')))
    with runtime['Lab'](args.folder.resolve()) as lab:
        if args.mode=='setup':
            workflow(lab,runtime,MODELS[0],True,setup=True)
        else:
            for managed in ([False,True] if args.model==MODELS[0] else [True,False]):
                workflow(lab,runtime,args.model,managed)


if __name__=='__main__':
    main()
