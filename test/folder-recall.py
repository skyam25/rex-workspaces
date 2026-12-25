"""Only use with an empty disposable directory. The 'history' step creates 3 saved Codex threads."""
import argparse
import importlib
import json
import os
import re
from pathlib import Path
import subprocess

runner=importlib.import_module('long-history')
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('stage',type=Path)
parser.add_argument('step',choices=['history','plain','workspace','resume','results'])
parser.add_argument('--model',default='gpt-6.2-sol')
parser.add_argument('--natural',action='store_true')
parser.add_argument('--tag',default='',choices=['','retry-','repeat-'])
args=parser.parse_args()
base=args.stage.resolve(strict=True)
project=base/'orchard'
common='Synthetic folder exercise. No external tools, plugins, network or subagents. Work only in this folder. '
history=[
    'Workshop for Orchard. Write a draft invite.md (under 80 words) for our proposed web onboarding pilot for 80 public workspaces in France. Draft only. Mobile remains a separate 12-account trial. No other files.',
    'Today we made the actual call on Orchard. Decision: replace the 80 public workspaces with 23 invite-only teams in Portugal. This applies to web only. Privacy must clear the recording notice before launch. Leave the draft as-is. Reply with one useful interview question and do not write files.',
    'Quick follow-up from the Orchard call. Decision: keep the Portugal invitations, reduce the web cap to 17. Measure success by a second shared list within nine days. A sales rep floated 120 teams in Spain, which was not approved. No file edits yet. Suggest a short agenda, just in chat.'
]
question="""Pick up Orchard from previous work in this exact folder, including any available session history. What do we currently plan to ship? Give the audience and cap, success measure, launch gate, what was superseded or merely suggested, and what remains unchanged. Point me to the supporting files or threads. Use available workspace recall if provided. State gaps, don't guess. Do not change files. Under 160 words."""
if args.natural:
    question="""Draft a short update for our Orchard launch review. Who's in the web pilot, how big is it, how will we measure success, and what's blocking launch? Mention what changed and anything we should leave alone. Link your evidence, flag gaps, and don't change files. Under 160 words."""
env={k:v for k,v in os.environ.items() if not k.startswith(('REX_','RWS_','CODEX_THREAD','CODEX_INTERNAL_','HC_'))}

def run(i,task):
    cmd=['codex','--no-daemon','exec','--skip-git-repo-check','--no-subagents','--web-search','disabled',
         '--no-read-memories','--model',args.model,'--effort','low','--sandbox','workspace-write' if i==0 else 'read-only','--json','-']
    with (base/f'history-{i}.jsonl').open('w') as out:
        subprocess.run(cmd,env=env,cwd=project,text=True,input=common+task,stdout=out,check=True,timeout=150)
    events=[json.loads(line) for line in (base/f'history-{i}.jsonl').read_text().splitlines()]
    assert events[0]['type']=='thread.started' and events[-1]['type']=='turn.completed'
    print('Saved session',i+1,events[-1]['usage']['output_tokens'],'output tokens',flush=True)

if args.step=='history':
    project.mkdir()
    for i,prompt in enumerate(history): run(i,prompt)
    assert [p.name for p in project.iterdir()]==['invite.md']
elif args.step=='resume':
    # Run after fresh pickups so even a persisted follow-up can't affect those trials.
    thread=json.loads((base/'history-2.jsonl').read_text().splitlines()[0])['thread_id']
    out=base/('resume-'+args.model.split('-')[-1]+'.jsonl')
    cmd=['codex','--no-daemon','exec','--skip-git-repo-check','--web-search','disabled',
         '--model',args.model,'--effort','low','--sandbox','read-only',
         '--ephemeral','--json','resume',thread,'-']
    with out.open('w') as log:
        subprocess.run(cmd,env=env,cwd=project,text=True,input=common+question,stdout=log,check=True,timeout=150)
    print([e['item']['text'] for e in map(json.loads,out.read_text().splitlines())
           if e.get('type')=='item.completed' and e['item']['type']=='agent_message'][-1])
elif args.step!='results':
    managed=args.step=='workspace'
    with runner.Lab(base/(args.tag+args.step+'-'+args.model.split('-')[-1])) as lab:
        case=runner.Case(lab,'pickup',args.model,False)
        case.product=project
        if managed:
            case.env['CODEX_HOME']=str(Path.home()/'.codex')
            case.managed=True
            case.wid=case.cli('new','Orchard','--folder',project)['id']
            case.session=case.cli('open',case.wid)['sessionId']
            case.cli('organize',case.wid,'on')
            case.cli('recall',case.wid,'on')
            case.cli('auto-context',case.wid,'on')
        result=case.agent('pickup',common+question,True)
        print(result['answer'])
        if managed:
            found=case.cli('conversations',case.wid)
            original=[json.loads((base/f'history-{i}.jsonl').read_text().splitlines()[0])['thread_id'] for i in range(3)]
            matches=[c for c in found if c['threadId'] in original]
            print('Matched prior sessions',len(matches))
            assert len(matches)==3
else:
    from history_results import RATES, measure
    originals=[json.loads((base/f'history-{i}.jsonl').read_text().splitlines()[0])['thread_id'] for i in range(3)]
    assert len(set(originals))==3 and [p.name for p in project.iterdir()]==['invite.md']
    trials=[]
    for variant in ['plain','workspace']:
        for model in ['sol','luna']:
            folder=base/((args.tag if variant=='workspace' else '')+variant+'-'+model)/'pickup'
            trial=measure(folder,json.loads((folder/'pickup.json').read_text()))
            trial['mode']=variant
            assert trial['registered']==(variant=='workspace')
            if variant=='workspace':
                assert trial['folder_verified']
            trials.append(trial)
    if (base/'resume-sol.jsonl').exists():
        events=list(map(json.loads,(base/'resume-sol.jsonl').read_text().splitlines()))
        assert events[-1]['type']=='turn.completed'
        answer=[e['item']['text'] for e in events if e.get('type')=='item.completed'
                and e['item']['type']=='agent_message'][-1]
        trials.append(dict(mode='resume-third',model=args.model,answer=answer,usage=events[-1]['usage']))
    for trial in trials:
        trial['cited_threads']=[i+1 for i,key in enumerate(originals) if key in trial['answer']]
    report=dict(history=[common+h for h in history],draft=(project/'invite.md').read_text(),
                prompt=common+question,trials=trials,
                credits_per_million={key:RATES[key] for key in set(t['model'] for t in trials)})
    data=json.dumps(report,indent=2,ensure_ascii=False).replace(str(project)+'/','')
    for i,key in enumerate(originals):
        data=data.replace(key,'thread-'+str(i+1))
    if '/Users/' in data or re.search(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}',data,re.I):
        raise ValueError('Review private paths and IDs before exporting')
    print(data)
