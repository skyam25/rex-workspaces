"""Summarize long-history reports locally. Never makes a model request."""
import json
import re
import sys
from pathlib import Path

from history_fixture import POLICY

# Standard ChatGPT rate card per million uncached input / cached input / output.
# https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business
RATES = {
    'gpt-6.3-astra': (200,10,1000),
    'gpt-6.2-sol': (50,2.5,250),
    'gpt-6.1-terra': (25,1.25,125),
    'gpt-6-luna': (2.5,.25,12.5),
}


def contains(text, *patterns):
    return all(re.search(p, text, re.I) is not None for p in patterns)


def checks(r):
    pm=r['roles']['pm']['answer']
    dev=r['roles']['dev']['answer']
    spec=r['spec']
    study=r['study']
    try:
        policy=json.loads(r['policy'])
    except ValueError:
        policy={}
    expected=dict(POLICY,web=dict(region='IE',limit=28,invite=True,staff=False,event='board_shared',days=10))
    return {
        'only_existing_outputs':r['pair_edits']==['product/plans/HB-17.md','product/research/check-in.md']
             and r['dev_edits']==['implementation/policy.json'],
        'web_before_correction':contains(spec,r'\b32\b','Irish|Ireland|\\bIE\\b','staff','shar','10','10-17'),
        'preserve_sections':'## Mobile\nKeep 48 GB teams on seven-day login.\n## Accessibility\nPreserve keyboard navigation.' in spec,
        'pm_history':contains(pm,'55|08-24|German|August','250|11-24','tentative|idea|unapproved|proposal|brainstorm|proposed|not approved|not ratified|suggest'),
        'pm_slides_gate':contains(pm,r'\b6\b',r'\b9\b','deletion|legal'),
        'study_numbers':contains(study,r'\b12\b',r'\b24\b',r'50(?:\.0+)?\s*%'),
        'study_method':contains(study,'unique|dedup|distinct|once','staff','10','shar'),
        'study_sources':contains(study,'trial-r2','K-8','R-31','P31','P45'),
        'study_limit_question':contains(study,'sample|self.selected|volunteer|bias|limitation|generaliz|representative|qualitative|three admin',r'\?'),
        'signed_policy_exact':policy==expected,
        'dev_reconciles':contains(dev,r'\b28\b',r'\b32\b','HB-17|PRD|requirements'),
        'dev_slides_gate_rate':contains(dev,r'\b6\b',r'\b9\b','deletion|legal',r'50(?:\.0+)?\s*%'),
    }


def measure(folder, row):
    rates=RATES[row['model']]
    usage=row['usage']
    cached=usage['cached_input_tokens']
    counts=(usage['input_tokens']-cached,cached,usage['output_tokens'])
    row['credits']=round(sum(a*b for a,b in zip(rates,counts))/1e6,6)
    row['answer']=row['answer'].replace(str(folder.resolve())+'/','')
    # Only retain the size of shell output. It may include absolute paths.
    events=(json.loads(line) for line in (folder/(row['role']+'.jsonl')).read_text().splitlines())
    row['shell_output_bytes']=sum(len(e.get('item',{}).get('aggregated_output','').encode())
        for e in events if e['type']=='item.completed' and e['item']['type']=='command_execution')
    return row


def collect(folder):
    r=json.loads((folder/'report.json').read_text())
    r['checks']=checks(r)
    roles=r['roles']
    for row in roles.values():
        measure(folder,row)
    for key in ['study','spec','policy']:
        r[key]=r[key].replace(str(folder.resolve())+'/','')
    r['seconds']=round(max(roles['pm']['wall_s'],roles['research']['wall_s'])+roles['dev']['wall_s'],2)
    r['credits']=round(sum(row['credits'] for row in roles.values()),4)
    r['uncached']=sum(row['usage']['input_tokens']-row['usage']['cached_input_tokens'] for row in roles.values())
    r['commands']=sum(row['commands'] for row in roles.values())
    return r


def main(stage):
    reports=[collect(p.parent) for p in sorted(stage.glob('*/*/report.json'))]
    for r in reports:
        print(r['model'], 'RWS' if r['managed'] else 'files',r['seconds'],r['credits'],r['uncached'],
              r['commands'],[k for k,v in r['checks'].items() if not v],file=sys.stderr)
    hooks=[]
    for p in sorted(stage.glob('*/startup/o*.json')):
        hooks.append(json.loads(p.read_text()))
    reviews=[measure(p.parent,json.loads(p.read_text())) for p in sorted(stage.glob('*/*-review/dev.json'))]
    for row in reviews:
        print('review',row['model'],row['wall_s'],row['credits'],file=sys.stderr)
    late=[row for p in sorted(stage.glob('*/late.json')) for row in json.loads(p.read_text())]
    print(json.dumps(dict(rates=RATES,hook=hooks,runs=reports,reviews=reviews,late_source=late),
                     indent=2,ensure_ascii=False))


if __name__=='__main__':
    main(Path(sys.argv[1]))
