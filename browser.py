"""Chromium product checks. No personal files or third-party fixtures."""
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json
import shutil
import subprocess
from hashlib import sha256
import sys

from playwright.sync_api import sync_playwright, expect
from release import ROOT, WEB, stage

@contextmanager
def site(live):
    if live:
        yield 'https://loaff123.github.io/shadecrest/'
        return
    with TemporaryDirectory() as temp:
        stage(Path(temp)/'shadecrest')
        handler = partial(SimpleHTTPRequestHandler, directory=temp)
        with ThreadingHTTPServer(('127.0.0.1',0), handler) as server:
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                yield f'http://127.0.0.1:{server.server_port}/shadecrest/'
            finally:
                server.shutdown()
                thread.join()


def exercise(browser, url, dest, width, height):
    page = browser.new_page(viewport=dict(width=width,height=height))
    page.set_default_timeout(12000)
    errors, requests = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('requestfailed', lambda r: errors.append(r.url))
    page.on('console',lambda x: errors.append(x.text) if x.type in ['warning','error'] else None)
    page.on('response',lambda r: errors.append(r.url) if r.status>=400 else None)
    page.context.on('request',lambda r: requests.append((r.method,r.url)))

    loc=page.locator
    def fits():
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
        assert page.evaluate("""()=>[...document.querySelectorAll('input:not([hidden]),button,select')]
            .every(e=>e.labels?.length||e.textContent.trim()||e.ariaLabel)""")
    def settled():
        expect(loc('#stats')).to_have_attribute('aria-busy','false')
    page.goto(url)
    expect(loc('#count')).to_have_text('3 peaks')
    page.reload()
    expect(loc('#count')).to_have_text('3 peaks')
    expect(loc('#stats')).to_contain_text('336.79 W')
    expect(loc('#array button.bypass')).to_have_count(3)
    expect(loc('#bands div')).to_have_count(2)
    expect(loc('#insight')).to_contain_text('window edge')
    fits()
    page.screenshot(path=dest/f'en-{width}.png',full_page=True)
    page.keyboard.press('Tab')
    expect(loc('#lang')).to_be_focused()
    page.keyboard.press('Enter')
    expect(loc('html')).to_have_attribute('lang','zh-CN')
    expect(loc('#count')).to_have_text('3 个峰')
    fits()
    page.screenshot(path=dest/f'zh-{width}.png',full_page=True)
    loc('#lang').click()
    loc('#cursor').press('Home')
    expect(loc('#probe')).to_contain_text('0.000 V')
    loc('#plot').click()
    expect(loc('#probe')).not_to_contain_text('0.000 V')
    loc('#points button').first.click()
    expect(loc('#probe')).to_contain_text('164.72 W')
    loc('#target').press('End')
    expect(loc('#bands div')).to_have_count(1)
    expect(loc('#bands')).to_contain_text('Outside window')
    loc('#array button').nth(3).click()
    loc('#light').press('ArrowRight')
    expect(loc('#array button').nth(3)).to_contain_text('451')
    loc('#reset').click()
    settled()
    loc('#repairs button').first.click()
    settled()
    expect(loc('#stats')).to_contain_text('508.56 W')
    loc('#reset').click()
    settled()
    expect(loc('#limits .here')).to_contain_text('106.479')
    loc('#limits button').nth(2).click()
    settled()
    expect(loc('#stats b').nth(1)).to_have_text('309.32 W')
    expect(loc('#limits .here')).to_contain_text('139.320 V')
    loc('#full').click()
    settled()
    expect(loc('#stats b').nth(1)).to_have_text('432.90 W')
    loc('#preset').select_option('blocked')
    expect(loc('#insight')).to_contain_text('above open-circuit')
    loc('#list').fill('0,0,0')
    loc('#apply').click()
    expect(loc('#insight')).to_contain_text('All sections')
    expect(loc('#cursor')).to_be_disabled()
    loc('#list').fill('500,')
    loc('#apply').click()
    expect(loc('#problem')).to_contain_text('integers')
    loc('#list').fill('1000, 1000, 1000')
    loc('#temp').fill('25')
    loc('#low').fill('0')
    loc('#apply').click()
    expect(loc('#stats')).to_contain_text('219.96 W')
    loc('#list').fill(','.join(str(50*i) for i in range(1,25)))
    loc('#apply').click()
    expect(loc('#array button')).to_have_count(24)
    fits()
    if width==1366:
        loc('#light').evaluate("""e=>{
            for(let n=901;n<=940;n++){
                e.value=n
                e.dispatchEvent(new Event('input',{bubbles:true}))
            }
        }""")
        settled()
        expect(loc('#array [aria-pressed=true]')).to_contain_text('940')
    loc("#list").fill("1"+",0"*23)
    loc("#drop").fill("1")
    loc("#full").click()
    expect(loc("#stats")).to_contain_text("1.63e-9 W")
    expect(loc("#plot")).to_contain_text("10^(-9)")
    fits()
    loc("#preset").select_option("uniform")
    expect(loc("#array button")).to_have_count(3)
    loc("#preset").select_option("roof")
    expect(loc("#array button")).to_have_count(9)
    count=len(requests)
    page.context.set_offline(True)
    loc('#file').set_input_files(dict(name='bad.json',mimeType='application/json',buffer=b'{"x":2,"x":3}'))
    expect(loc('#fileNote')).to_contain_text('Duplicate')
    expect(loc('#array button')).to_have_count(9)
    loc('#file').set_input_files(ROOT/'examples/edge.json')
    expect(loc('#count')).to_have_text('2 peaks')
    loc('#file').set_input_files(ROOT/'examples/roof.json')
    expect(loc('#count')).to_have_text('3 peaks')
    loc('#target').press('Home')
    for _ in range(7):
        loc('#target').press('PageUp')
    loc('#target').press('ArrowLeft')
    expect(loc('#target')).to_have_value('70')
    names=set()
    for key in ['string','analysis','peaks','curve','recovery','bandFile']:
        with page.expect_download() as info:
            loc('#'+key).click()
        file=info.value
        name=file.suggested_filename
        names.add(name)
        assert file.path().read_bytes()==(dest/'cli'/name).read_bytes(),name
    assert names=={path.name for path in (dest/'cli').iterdir()}
    assert len(requests)==count
    page.context.set_offline(False)
    for name in WEB:
        if name=='.nojekyll':
            continue
        data=page.evaluate("""async name=>{
            const r=await fetch(name,{cache:'no-store'})
            if(!r.ok) throw Error(name)
            return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())))
        }""",name)
        assert bytes(data)==sha256((ROOT/name).read_bytes()).digest(),name
    assert not errors,errors
    assert all(m=='GET' and u.startswith(url) for m,u in requests),requests
    page.close()
    print('PASS',width,height,'assets, layout, keyboard, language, solar peaks, file privacy, downloads')


if __name__=='__main__':
    output=Path(sys.argv[1]).resolve()
    output.mkdir(parents=True)
    subprocess.run(['node','cli.mjs','export','examples/roof.json',output/'cli'],cwd=ROOT,
                   check=True,stdout=subprocess.DEVNULL)
    with site('--live' in sys.argv) as base, sync_playwright() as p:
        with p.chromium.launch(executable_path=shutil.which('chromium')) as b:
            print(base,b.version)
            for view in [(1366,900),(390,844),(320,720),(768,1024)]:
                exercise(b,base,output,*view)
