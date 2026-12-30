import json,html,pathlib,statistics
E=pathlib.Path('evidence')
def read(n):return json.loads((E/n).read_text())
r=read(next(x['file'] for x in read('manifest.json')['runs'] if x['mode']=='story'))
rows=read(r['terms']['session']+'.proof.json')
samples=list(map(json.loads,(E/'bench.jsonl').read_text().splitlines()))
agg={}
for x in samples:
 k=x['scenario']+' / '+x['policy']
 a=agg.setdefault(k,dict(n=0,ms=[],excess=x['excess'],unpaid=x['unpaid']))
 a['n']+=1;a['ms'].append(x['ms'])
for a in agg.values():a['medianMs']=round(statistics.median(a.pop('ms')),2)
(E/'aggregate.json').write_text(json.dumps(agg,indent=2))
esc=html.escape
s="""<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'"><meta name="referrer" content="no-referrer"><title>TokenFlow · interruption receipt</title>
<style>*{box-sizing:border-box}body{max-width:880px;margin:auto;background:#f4f5ee;color:#153733;font:17px/1.55 system-ui;padding:4vw}article{background:white;border:1px solid #ccdcd4;border-radius:18px;padding:24px;margin:14px 0}header,summary,a{font-weight:650;color:#006553}summary{cursor:pointer}pre,a,code{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px}h1{font-size:clamp(30px,5vw,56px);line-height:1.08}b{display:block;font-size:23px}p{white-space:pre-wrap}aside{background:#d4efe3;border-radius:14px;padding:18px}
body{max-width:990px;padding:clamp(16px,4vw,52px);background:#f5f6ef;color:#112f2d}header{font:700 12px/1.6 ui-monospace,monospace;letter-spacing:.09em}h1{letter-spacing:-.055em;margin:.58em 0 .35em;font-size:clamp(37px,6vw,66px)}h2{margin:42px 0 12px;letter-spacing:-.035em;line-height:1.2}aside{background:#103e36;color:white;padding:24px}aside b{color:#c5f5b7;font-size:clamp(21px,3vw,32px)}nav,section{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}nav a{padding:10px 14px;border:1px solid #9fb9ae;border-radius:22px;text-decoration:none}nav a:first-child{background:#006553;color:white}section div{flex:1;background:#e3ece3;padding:12px 16px;border-radius:12px;font-size:15px}section b{font-size:34px;line-height:1.25}summary{padding:10px 0}pre{font-size:12px;background:#eef4ee;padding:12px}a:hover,summary:hover{text-decoration:underline}a:focus-visible,summary:focus-visible{outline:3px solid #b55218}article{padding:20px}article b{margin:8px 0}article p{overflow-wrap:anywhere}html{scroll-padding-top:18px}small{display:block;margin:14px 0}
</style>
<header>TOKENFLOW &nbsp; / &nbsp; STELLAR TESTNET &nbsp; / &nbsp; RECORDED REPLAY</header>
<h1>68 tokens generated.<br>50 paid for.</h1>
<p>Real Qwen2.5 inference, interrupted before the third acknowledgment. This recorded testnet session requires no wallet. Nothing runs or signs here.</p>
<section><div><b>68</b>Generated</div><div><b>50</b>Acknowledged</div><div><b>18</b>Unacknowledged</div></section>
<aside><b>0.050 XLM paid · 0.950 XLM refunded</b>1.000 test XLM deposited · 0.0318301 XLM network fees separately</aside>
<nav><a href="#ack">1 · Inspect ACK</a><a href="https://stellar.expert/explorer/testnet/tx/CLOSEID">2 · Verify close ↗</a><a href="#verify">3 · Reproduce</a><a href="#watch">Offline watcher</a></nav>
<small>Two signed batches × 25 tokens × 0.001 XLM. Generated tokens do not establish delivery. The buyer pays for acknowledged output. The provider risks one unpaid offered batch.</small>
<h2 id="ack">Follow the acknowledgments</h2>"""
s=s.replace('CLOSEID',r['transactions'][-1]['id'])
for row in rows:
 b=row['batch']; paid='binding' in row
 s+=f"""<article><header>BATCH {b['index']} · {b['units']} TOKENS</header><b>{("%.3f XLM cumulative"%(int(b['amount'])/1e7)) if paid else 'Interrupted · no signature'}</b><p>{esc(b['text'])}</p><details><summary>{'Inspect signed ACK and IDs' if paid else 'Inspect unaccepted offer'}</summary><pre>{esc(json.dumps(row,indent=2))}</pre></details></article>"""
s+='<h2>On-chain record</h2><article><code>'+r['terms']['channel']+'</code>'
for label,t in zip(['Upload','Open','Close and refund'],r['transactions']):
 s+=f"""<p>{label} · ledger {t['ledger']}<br><a href="https://stellar.expert/explorer/testnet/tx/{t['id']}" rel="noreferrer">{t['id']}</a></p>"""
s+='''</article><h2 id="verify">Reproduce the receipt</h2><p>From the candidate root with Node 26.14.0, follow README.md. Install the released Stellar JS SDK once, then verify offline.</p><pre>(cd verify &amp;&amp; npm ci --ignore-scripts) &amp;&amp; node verify/validate.mjs</pre>
<p>Checks signed ACKs, voucher amounts, opening and closing transaction signatures, archived transfers and recorded balance arithmetic. Upload records and original WASM are withheld for build-path privacy. Of the story fees, 0.0057512 XLM is the reported upload fee. An archive alone cannot establish consensus. Explorer links need internet access.</p>
<h2 id="watch">Gateway offline · fixture</h2>
<p>Three deterministic batches. The buyer initiated close at ledger 6506634. A separate watcher settled 0.075 XLM at 6506635 before deadline 6506650. The buyer recovered 0.925 XLM at 6506652. Controlled test only.</p>'''
w=read(next(x['file'] for x in read('manifest.json')['runs'] if x['mode']=='watch'))
s+='<article><code>'+w['terms']['channel']+'</code>'
for label,t in zip(['Initiate close','Watcher settlement','Refund'],w['transactions'][2:]):
 s+=f'<p>{label}<br><a href="https://stellar.expert/explorer/testnet/tx/{t["id"]}">{t["id"]}</a></p>'
s+='''</article><h2>What if the buyer authorized the maximum?</h2><p>Under a maximum fallback, authorization could remain at 1 XLM without a final signature. This run authorized 0.050 XLM. The comparison models a documented policy. It measures no upstream service or actual overcharge.</p><details><summary>Local policy harness · 48 observations</summary>Six repeats per policy and scenario. Median local time in milliseconds, excess authorization in stroops, unpaid delivery in tokens. Fees and inference excluded. The interruption case stops at 25 acknowledged tokens, earlier than the recording.<pre>'''+esc(json.dumps(agg,indent=2))+'</pre></details></html>'
Path=pathlib.Path
Path('static/index.html').write_text(s)
