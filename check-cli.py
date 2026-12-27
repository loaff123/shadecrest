"""Black-box replay and damaged output checks. Requires Node and Python only."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


def run(*args, fail=False):
    process = subprocess.run(args, capture_output=True, timeout=20)
    if process.returncode != (2 if fail else 0):
        raise AssertionError((args, process.returncode, process.stderr[:300]))
    if fail:
        assert not process.stdout and process.stderr
    else:
        return json.loads(process.stdout)


node = ['node', 'cli.mjs']
with TemporaryDirectory() as temp:
    root = Path(temp)
    for filename in sorted(Path('examples').glob('*.json')):
        out = root/filename.stem
        result = run(*node,'analyse',filename)
        assert run(*node,'export',filename,out)==run(*node,'check',filename,out)
        assert json.loads((out/'analysis.json').read_bytes())==result
        run(*node,'export',filename,out,fail=True)
        for file in sorted(out.iterdir()):
            saved=file.read_bytes()
            file.write_bytes(b'!'+saved[1:])
            run(*node,'check',filename,out,fail=True)
            file.write_bytes(saved)
    bad=root/'bad.json'
    for data in [b'\xff',b'{}',b'{"x":0,"x":0}',b' '*8193]:
        bad.write_bytes(data)
        run(*node,'analyse',bad,fail=True)
    run(*node,'analyse',root,fail=True)
    run(*node,'demo','extra',fail=True)
    print('Six exports verified, all 36 same-size corruptions detected')
    sample='examples/roof.json'
    run(*node,'bands',sample,'101',fail=True)
    run(*node,'export',sample,root/'high', '100')
    assert run(*node,'check',sample,root/'high','100')['peaks']==3
    run(*node,'check',sample,root/'high',fail=True)
    assert run(*node,'bands',sample,'100')==json.loads((root/'high'/'analysis.json').read_bytes())['coverage']
