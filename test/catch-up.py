"""Optional single real read-only Codex pickup in a private Rex server."""
from pathlib import Path
import importlib
import json
import re
import subprocess
import sys

runner = importlib.import_module('long-history')
prompt = subprocess.check_output(['node','--input-type=module','-e',
    "import {catchUpPrompt} from './core/catch-up-prompt.mjs';console.log(catchUpPrompt)"],text=True).strip()
with runner.Lab(Path(sys.argv[1]).resolve()) as lab:
    case=runner.Case(lab,'ops','gpt-6.2-sol',True)
    case.cli('note',case.wid,'Weekend service desk. Keep the weekday rota unchanged.')
    case.cli('task',case.wid,'add','Confirm Saturday coverage','--status','waiting')
    case.cli('decision',case.wid,'Escalate to the desk manager.','--scope','Weekend')
    case.cli('source',case.wid,'track','https://example.invalid/ops','--kind','Shared original',
             '--title','Confluence runbook','--scope','Weekend')
    (case.product/'change.md').write_text(
        '# Operations meeting\nWeekend rota change approved by the duty manager.\n'
        'Decision: Route weekend escalations to the on-call lead instead of the desk manager.\n'
        'Saturday coverage still needs confirmation. Morgan could cover, but has not agreed.\n'
        'Who will update the Confluence runbook after confirmation?\n')
    case.cli('organize',case.wid,'on')
    before=case.cli('catch-up',case.wid)
    result=case.agent('review',prompt,True)
    after=case.cli('catch-up',case.wid)
    assert before['revision']==after['revision'] and runner.snapshot(case).keys()=={'product/change.md'}
    assert result['registered'] and result['rws_reads'] and not result['nonzero']
    result['answer']=result['answer'].replace(str(case.product)+'/','')
    data=json.dumps(dict(prompt=prompt,unchanged=True,result=result),indent=2)
    assert '/Users/' not in data and not re.search(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}',data,re.I)
    (lab.home/'review-result.json').write_text(data)
    print(result['answer'])
