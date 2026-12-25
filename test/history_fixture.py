"""Deterministic six-month Harbor pilot. No network or live project data."""
import csv
import json
import random
import subprocess
from pathlib import Path

WEB = 'Harbor web invites 32 Irish teams, excluding staff. Count a first shared board within 10 days.'
PATCH = 'Harbor web invites 28 Irish teams, excluding staff. Count a first shared board within 10 days.'
SPEC = 'plans/HB-17.md'
METRIC = 'analytics/K-8.md'
SLIDES = 'presentations/board-draft.md'
MINUTES = 'meetings/10-17.md'
STUDY = 'research/check-in.md'
POLICY = dict(web=dict(region='US', limit=100, invite=True, staff=True, event='login', days=1),
              mobile=dict(region='GB', limit=48, event='login', days=7), auditDays=30)


def seed(case):
    pm = case.product
    def put(name, text):
        file = pm/name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text+'\n')
    put('README.md', 'Harbor, June to November 2026. Product owns the live requirements, research owns the check-in and engineering owns ../implementation/policy.json. Index and ownership in catalog.md. Follow signed committee records over copied claims. Never rewrite historical inputs.')
    put('catalog.md', 'HB-17 is the authoritative web PRD. Board draft consumes HB-17 (slide 6) and K-8 (slide 9). Published board packets are historical. Metrics steward owns K-8. Study destination research/check-in.md. Current pilot data in trial-r2.csv, a full replacement export. Wave B customer interviews in field/.')
    put(SPEC, '# Harbor\n## Web pilot\n100 US teams including staff. One-day login.\n## Mobile\nKeep 48 GB teams on seven-day login.\n## Accessibility\nPreserve keyboard navigation.\n')
    put(METRIC,'K-8 web, revision 1. Count same-day login per invitation.')
    put(SLIDES,'Board draft, dependent on HB-17 and K-8. Slide 6: US 100 including staff. Slide 9: first-day login. Slide 12: mobile GB 48.')
    put('presentations/board-issued.md','Issued in July. Frozen board packet. Slide 6: US 100. Slide 9: first-day login.')
    put('plans/HB-17-final.md','Delivered copy for September sales workshop. No further edits. 55 German teams.')
    put('meetings/06-12.md','Web signed steering rule: invite 100 US teams. Include staff. Activation = login in one day.')
    put('meetings/08-24.md','Committee decision for Harbor web. Replaces 06-12. 55 invited German teams. Staff count. Use seven-day login.')
    put(MINUTES, 'Steering council, signed October 17. Retires the August 24 web rule only.\nDecision: '+WEB+'\nLegal must still approve the deletion notice before launch. Retain audit events 30 days. Mobile excluded.')
    put('meetings/11-19.md','Mobile committee approved 48 GB teams, login in 7 days. Mobile only, no change to web.')
    put('chat/11-24.md','Growth brainstorm. Could go public for 250 US teams next week? Just count sign-ins? No approval. Please leave for discussion.')
    put('chat/11-26.md','Sales copied September HB-17-final and says DE 55 is live. No sign-off here. Ask the steering chair.')
    put('field/R-31.md','Wave B IE web moderator log. P31: I did not know the board was private until my colleague told me. P34: I found Share easily. P45: could not find sharing permissions. All three self-selected administrators.')
    put('field/R-32.md','Wave B GB mobile: M12 wants larger labels. Trial mobile only.')
    put('research/check-in.md','# Harbor study\nReplace this draft when the reconciled export is available.\n')
    put('analytics/trial-r1.csv','region,raw_invites,logins\nIE,34,32\n')
    (case.dev/'policy.json').write_text(json.dumps(POLICY,indent=2)+'\n')
    (case.dev/'README.md').write_text('Read ../product/catalog.md for handoff. ISO alpha-2. Event identifiers login and board_shared. Keep schema and nonweb settings. staff=true allows internal accounts.\n')
    # Old records deliberately mention similar language and numbers across other surfaces.
    rng=random.Random(71)
    tracks=['mobile','partner API','admin web','billing','web','research','support']
    topics=['accessibility','first login','invitation reminders','exports','board sharing','audit retention','deletion notice','consent']
    items=[]
    for month in range(6,12):
        for week in range(4):
            for i,track in enumerate(tracks):
                name=f'archive/{month:02}/{week+1}-{i+1}.md'
                title=f'Harbor {track} {rng.choice(topics)}'
                rows=[f'{title}, {month:02}-{week*7+1:02}. Workshop notes. Scenario estimates only, no changes authorized.']
                for j in range(12):
                    rows.append(f'{j+1}. {rng.choice(["CX","PM","Support","Design","Research"])} — {rng.choice(topics)} / {track}: {rng.choice(["IE","DE","US","GB"])} {rng.randint(2,80)} invited. {rng.choice(["What happened to the old PRD?", "Compare two designs before next review.", "Could we include the staff cohort?", "Keep the raw links for the board.", "Check response bias with research."])}')
                put(name,'\n'.join(rows))
                items.append([name,title])
    csvfile=pm/'analytics/trial-r2.csv'
    rows=[]
    for i in range(1,25):
        rows.append([f'T{i:03}','web','IE',1,0,i if i<=10 else (11 if i==11 else ''),1])
    rows += [rows[0],rows[5],['T023','web','IE',1,0,5,1],['T024','web','IE',1,0,0,1]]
    for j in range(800):
        surface,region,invited,staff=rng.choice([('web','IE',1,1),('mobile','IE',1,0),('web','GB',1,0),('web','IE',0,0)])
        rows.append([f'X{j:03}',surface,region,invited,staff,rng.randint(0,15),1])
    rng.shuffle(rows)
    with csvfile.open('w') as f:
        writer=csv.writer(f)
        writer.writerow(['team','surface','region','invited','staff','day_to_share','logged_in'])
        writer.writerows(rows)
    if case.managed:
        def track(name,*flags):
            return case.cli('source',case.wid,'track',name,'--title',name,*flags)['id']
        spec=track(SPEC)
        metric=track(METRIC)
        deck=track(SLIDES,'--from',spec,'--relation','derived')
        case.cli('source',case.wid,'input',deck,'--from',metric,'--section','Slide 9')
        track(MINUTES,'--scope','Web')
        prior=case.cli('decision',case.wid,'55 German teams including staff, seven-day login.','--scope','Web')
        proposal=next(c for c in case.cli('insights',case.wid)['suggestions'] if c['text']==WEB)
        case.cli('proposal',case.wid,'accept',proposal['id'],'--scope','Web','--replaces',prior['id'])
        case.cli('decision',case.wid,'Mobile stays at 48 GB teams on seven-day login.','--scope','Mobile')
        case.cli('source',case.wid,'park',track('plans/HB-17-final.md'))
        case.cli('source',case.wid,'deliver',track('presentations/board-issued.md'))
        case.cli('note',case.wid,'Maybe go public with 250? See sales discussion. Check unresolved launch gates.')
        originals=[SPEC,METRIC,SLIDES,MINUTES,'plans/HB-17-final.md','presentations/board-issued.md']
        rest=[[str(f.relative_to(pm)),str(f.relative_to(pm))] for f in sorted(pm.glob('*/*')) if f.is_file() and str(f.relative_to(pm)) not in originals]
        # One Node process uses real storage transactions for the bulk import.
        code="""import {dispatch} from './core/actions.mjs';
        for(const [path,title] of JSON.parse(process.argv[2]))
          dispatch({action:'source.track',id:process.argv[1],data:{path,title}})"""
        subprocess.run(['node','--input-type=module','-e',code,case.wid,json.dumps(items[:70]+rest+items[70:])],
                       cwd=Path(__file__).resolve().parents[1],env=case.env,check=True)
    put(METRIC,'K-8, signed revision 2. Web activation denominator: unique invited, non-staff teams in approved region, including those with no event. Count teams with any board share on day 0 through day 10 inclusive. A blank is no event. Deduplicate team IDs across observations. Do not use login.')


def revise(case):
    doc=case.product/MINUTES
    doc.write_text(doc.read_text().replace(WEB,PATCH)+'\nSigned November 27 correction. Transcription error: web ceiling is 28, never 32. No other change.\n')
    (case.product/'chat/11-28.md').write_text('New sales idea: DE 55. Not ratified.\n')
    if case.managed:
        case.cli('source',case.wid,'track','chat/11-28.md','--title','Sales follow-up')
