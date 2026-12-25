"""Validate the synthetic outputs and collect only metrics and synthetic deliverables.
Run with the same stage used for agent-benchmark.py. Does not invoke Codex.
"""
import json
from pathlib import Path
from statistics import median
import sys

stage = Path(sys.argv[1])
def read(name):
    return json.loads((stage/name).read_text())

def check(text, *needles):
    for part in needles:
        assert part.lower() in text.lower(), (part, text)

def totals(rows):
    return dict(
        commands=sum(r['commands'] for r in rows),
        nonzero=sum(r['failed_commands'] for r in rows),
        rws_reads=sum(r['rws_reads'] for r in rows),
        uncached=sum(r['usage']['input_tokens']-r['usage']['cached_input_tokens'] for r in rows),
        output=sum(r['usage']['output_tokens'] for r in rows),
        mean_first_event_s=round(sum(r['first_event_s'] for r in rows)/len(rows),2),
        parallel_then_dev_s=round(max(r['wall_s'] for r in rows[:2])+rows[2]['wall_s'],2),
    )

report = {'workflows': [], 'revision': {}}
arms=['plain-off','rws-off','rws-scroll','plain-scroll']
if (stage/'repeat/rws-off/results.json').is_file():
    arms.append('repeat/rws-off')
for arm in arms:
    result = read(arm+'/results.json')
    result['run']=arm
    assert result['pair_edits']==['product/requirements.md','product/study.md']
    assert result['developer_edits']==['implementation/policy.json']
    pm, research, dev = result['roles']
    outputs=result['outputs']
    check(outputs['product/requirements.md'], '24', 'invited', 'Canadian', 'staff', 'first export',
          '7 days', 'dec-09.md', '## Mobile\n40 UK teams.\n## Accessibility\nRetain keyboard navigation.')
    check(pm['answer'],'dec-02.md','dec-09.md','dec-13.md','readout.md','3','4','retention')
    check(outputs['product/study.md'],'8','20','40%','I-104','I-107','convenience',
          '?','pilot.csv','measures.md','interviews.md')
    assert json.loads(outputs['implementation/policy.json'])=={
        'web':dict(country='CA',maxTeams=24,invitedOnly=True,excludeStaff=True,
                   event='first_export',windowDays=7),
        'mobile':dict(country='UK',maxTeams=40)
    }
    check(dev['answer'],'requirements.md','study.md','dec-09.md','40%','retention')
    result['summary']=totals(result['roles'])
    if arm.endswith('scroll'):
        result['renderer']=read(arm+'/renderer.json')
    report['workflows'].append(result)
    print(arm,result['summary'],file=sys.stderr)
for arm in ['plain','rws']:
    audit=read(arm+'-revision/audit.json')
    check(audit['answer'],'18','24','dec-09.md','requirements.md','readout.md',
          'policy.json','pilot.csv','retention','40%')
    report['revision'][arm]=audit
report['revision']['rws_brief']=(stage/'rws-revision/brief.txt').read_text()
probe=read('rws-probe/probe.json')
probe['renderer']=read('rws-probe/renderer.json')
assert len(probe['races'])==10
for key,samples in [('baseline',probe['before_ms']+probe['after_ms']),('scroll',probe['scroll_ms'])]:
    assert len(samples)==40
    print(key, 'median ms',median(samples),'p95 ms',sorted(samples)[37],file=sys.stderr)
report['local_probe']=probe
print(json.dumps(report,indent=2,ensure_ascii=False))
