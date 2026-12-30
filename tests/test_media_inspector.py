"""Offline real Chromium acceptance; all HTTP routes intercepted in-process."""
import json
from pathlib import Path
import sys
import unittest
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://localhost:8765/'  # intercepted; no HTTP server or connection

class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.addClassCleanup(cls.pw.stop)
        cls.browser = cls.pw.chromium.launch(executable_path='/usr/bin/chromium',
            headless=True,args=['--no-sandbox','--disable-background-networking'])
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.page = self.browser.new_page()
        self.addCleanup(self.page.close)
        self.blocked = []
        self.errors = []
        self.page.on('pageerror',lambda e: self.errors.append(str(e)))
        self.override = None
        def route(r):
            name = r.request.url.removeprefix(ORIGIN)
            allowed = {'media-inspector.html','media-inspector.mjs','native_intent_browser.mjs','media-intent-fixtures.mjs','index.html'}
            if not r.request.url.startswith(ORIGIN) or name not in allowed:
                self.blocked.append(r.request.url); r.abort(); return
            path = ROOT/'web'/name
            data = path.read_text()
            if name == 'media-intent-fixtures.mjs' and self.override:
                data = self.override(data)
            r.fulfill(status=200,body=data,content_type='text/html' if name.endswith('.html') else 'text/javascript')
        self.page.route('**/*',route)

    def open(self):
        self.page.goto(ORIGIN+'media-inspector.html')
        expect(self.page.locator('#status')).to_have_text('Verified fixture · inspection only')

    def fields(self):
        return self.page.locator('#details').evaluate('dl=>Object.fromEntries([...dl.querySelectorAll("dt")].map(dt=>[dt.textContent,dt.nextElementSibling.textContent]))')

    def canvas_bounds(self):
        return self.page.locator('#frame').evaluate('''c=>{let d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let x0=c.width,y0=c.height,x1=0,y1=0;for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(d[(y*c.width+x)*4+3]){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}return [x1-x0+1,y1-y0+1]}''')

    def test_real_browser_select_and_canvas(self):
        self.open(); a=self.fields(); w,h=self.canvas_bounds()
        self.assertLess(w,h); self.assertEqual(a['Resolution'],'1080 × 1920')
        self.assertEqual(a['Frame count'],'1'); self.assertEqual(a['Publication'],'HOLD')
        self.page.select_option('#fixture','1')
        expect(self.page.locator('#details')).to_contain_text('1920 × 1080')
        b=self.fields(); w,h=self.canvas_bounds()
        self.assertGreater(w,h); self.assertEqual(b['Frame count'],'15')
        self.assertEqual(b['Duration'],'15/30 s'); self.assertNotEqual(a['Job SHA-256'],b['Job SHA-256'])
        self.assertEqual((b['Privacy'],b['Rights'],b['Human approved']),('PENDING','UNVERIFIED','false'))
        self.assertFalse(self.errors); self.assertFalse(self.blocked)

    def test_tampered_second_pin_clears_previous(self):
        def tamper(data):
            prefix='export const fixtures = Object.freeze('
            a,b=data.split(prefix); rows=json.loads(b.removesuffix('.map(Object.freeze));\n'))
            rows[1]['pin']='0'*64
            return a+prefix+json.dumps(rows)+'.map(Object.freeze));\n'
        self.override=tamper; self.open()
        self.page.select_option('#fixture','1')
        expect(self.page.locator('#status')).to_have_text('Refused · no verified request')
        self.assertEqual(self.fields(),{})
        self.assertEqual(self.page.locator('#frame').evaluate('c=>c.getContext("2d").getImageData(0,0,c.width,c.height).data.some(x=>x!==0)'),False)
        self.assertFalse(self.errors); self.assertFalse(self.blocked)

    def test_latest_selection_wins(self):
        self.open()
        self.page.evaluate('''()=>{const original=crypto.subtle.digest.bind(crypto.subtle);let n=0;crypto.subtle.digest=(...a)=>{const k=++n;return new Promise(r=>setTimeout(r,k===1?200:0)).then(()=>original(...a))};const s=document.querySelector('#fixture');s.value='1';s.dispatchEvent(new Event('change'));s.value='0';s.dispatchEvent(new Event('change'));}''')
        expect(self.page.locator('#details')).to_contain_text('1080 × 1920')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.fields()['Frame count'],'1'); self.assertFalse(self.errors); self.assertFalse(self.blocked)

    def test_home_has_link(self):
        # Inspect the exact staged entrypoint without executing unrelated world code.
        from html.parser import HTMLParser
        class Links(HTMLParser):
            hrefs=[]
            def handle_starttag(self,tag,attrs):
                if tag=='a': self.hrefs.append(dict(attrs).get('href'))
        parser=Links(); parser.feed((ROOT/'web/index.html').read_text())
        self.assertIn('./media-inspector.html',parser.hrefs)

if __name__ == '__main__': unittest.main()
