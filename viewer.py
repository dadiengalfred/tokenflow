import json, html, pathlib, statistics

E = pathlib.Path('evidence')


def read(name):
    return json.loads((E / name).read_text())


manifest = read('manifest.json')
r = read(next(x['file'] for x in manifest['runs'] if x['mode'] == 'story'))
w = read(next(x['file'] for x in manifest['runs'] if x['mode'] == 'watch'))
rows = read(r['terms']['session'] + '.proof.json')
samples = list(map(json.loads, (E / 'bench.jsonl').read_text().splitlines()))

agg = {}
for x in samples:
    k = x['scenario'] + ' / ' + x['policy']
    a = agg.setdefault(k, dict(n=0, ms=[], excess=x['excess'], unpaid=x['unpaid']))
    a['n'] += 1
    a['ms'].append(x['ms'])
for a in agg.values():
    a['medianMs'] = round(statistics.median(a.pop('ms')), 2)
(E / 'aggregate.json').write_text(json.dumps(agg, indent=2))

esc = html.escape


def xlm(stroops, min_dec=3):
    v = int(stroops)
    whole, frac = divmod(v, 10_000_000)
    s = f'{frac:07d}'.rstrip('0')
    if len(s) < min_dec:
        s = s.ljust(min_dec, '0')
    return f'{whole}.{s}'


def short_hex(s, head=10, tail=8):
    if len(s) <= head + tail + 3:
        return s
    return f'{s[:head]}…{s[-tail:]}'


total_gen = sum(int(row['batch']['units']) for row in rows)
total_ack = sum(int(row['batch']['units']) for row in rows if 'binding' in row)
total_unack = total_gen - total_ack
signed_batches = sum(1 for row in rows if 'binding' in row)
deposit_stroops = 10_000_000
payout_stroops = int(r['payout'])
refund_stroops = int(r['refund'])
total_fees_stroops = sum(int(t['fee']) for t in r['transactions'])
upload_fee_stroops = int(r['transactions'][0]['fee'])
paid_pct = (payout_stroops / deposit_stroops) * 100
refund_pct = (refund_stroops / deposit_stroops) * 100
close_tx = r['transactions'][-1]
session_short = r['terms']['session'][:8]
model_label = r['terms']['inference']['tokenizer'].split('@')[0]

CSS = """
:root{
  --bg:#08090a;
  --surface-1:#0d0f12;
  --surface-2:#12151a;
  --surface-3:#171b22;
  --border:rgba(255,255,255,.08);
  --border-strong:rgba(255,255,255,.15);
  --ink:#f4f5f7;
  --ink-2:#9ba3af;
  --ink-3:#646d7a;
  --accent:#10b981;
  --accent-hi:#34d399;
  --accent-soft:rgba(16,185,129,.12);
  --accent-border:rgba(16,185,129,.30);
  --warn:#f59e0b;
  --warn-hi:#fbbf24;
  --warn-soft:rgba(245,158,11,.11);
  --warn-border:rgba(245,158,11,.30);
  --sans:ui-sans-serif,-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",system-ui,sans-serif;
  --mono:ui-monospace,"SF Mono","JetBrains Mono",Menlo,Consolas,monospace;
}
*{box-sizing:border-box;margin:0;padding:0}
html{
  background:var(--bg);
  color:var(--ink);
  font-family:var(--sans);
  font-size:15px;
  line-height:1.6;
  scroll-behavior:smooth;
  scroll-padding-top:76px;
  -webkit-font-smoothing:antialiased;
  text-rendering:optimizeLegibility;
}
body{
  min-height:100dvh;
  background:
    radial-gradient(ellipse 75% 440px at 50% -140px,rgba(16,185,129,.10),transparent 72%),
    radial-gradient(ellipse 40% 240px at 86% 6%,rgba(255,255,255,.035),transparent 70%),
    var(--bg);
  color:var(--ink);
  overflow-x:hidden;
}
a{color:var(--accent-hi);text-decoration:none;transition:color .15s ease,border-color .15s ease,background .15s ease}
a:hover{color:#6ee7b7}
a:focus-visible,summary:focus-visible{outline:2px solid var(--accent-hi);outline-offset:3px;border-radius:6px}
.mono{font-family:var(--mono);font-variant-numeric:tabular-nums}
.num{font-variant-numeric:tabular-nums}

/* Topbar */
.topbar{
  position:sticky;top:0;z-index:20;
  border-bottom:1px solid var(--border);
  background:rgba(8,9,10,.82);
  backdrop-filter:blur(14px);
  -webkit-backdrop-filter:blur(14px);
}
.topbar-inner{
  max-width:1160px;margin:0 auto;padding:0 24px;height:58px;
  display:flex;align-items:center;justify-content:space-between;gap:16px;
}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.brand-mark{
  width:28px;height:28px;border-radius:8px;flex:none;
  display:grid;place-items:center;
  background:linear-gradient(180deg,rgba(16,185,129,.22),rgba(16,185,129,.06));
  border:1px solid var(--accent-border);
  color:var(--accent-hi);
}
.brand-name{font-weight:650;font-size:15px;letter-spacing:-.02em;color:var(--ink)}
.brand-sep{color:var(--ink-3);font-family:var(--mono);font-size:12px}
.net-pill{
  display:inline-flex;align-items:center;gap:6px;
  font:500 11px/1 var(--mono);letter-spacing:.05em;text-transform:uppercase;
  color:var(--ink-2);background:var(--surface-2);border:1px solid var(--border);
  padding:5px 9px;border-radius:999px;white-space:nowrap;
}
.dot{width:6px;height:6px;border-radius:50%;background:var(--accent-hi);box-shadow:0 0 8px rgba(52,211,153,.75)}
.dot-warn{background:var(--warn-hi);box-shadow:0 0 8px rgba(251,191,36,.65)}
.top-nav{display:flex;align-items:center;gap:4px}
.top-nav a{
  font-size:13px;font-weight:500;color:var(--ink-2);
  padding:6px 10px;border-radius:8px;white-space:nowrap;
}
.top-nav a:hover{color:var(--ink);background:var(--surface-2)}
.top-nav a.nav-dash{
  margin-left:6px;
  color:var(--accent-hi);
  background:var(--accent-soft);
  border:1px solid var(--accent-border);
  font-weight:600;
}
.top-nav a.nav-dash:hover{background:rgba(16,185,129,.2);color:#6ee7b7}

/* Shell */
.wrap{max-width:1160px;margin:0 auto;padding:44px 24px 84px}

/* Hero */
.hero{
  display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,.98fr);
  gap:28px;align-items:stretch;margin-bottom:56px;
}
.hero-copy{display:flex;flex-direction:column;justify-content:center;padding:8px 0}
.eyebrow{
  display:inline-flex;align-items:center;gap:8px;align-self:flex-start;
  font:500 11px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;
  color:var(--accent-hi);background:var(--accent-soft);border:1px solid var(--accent-border);
  padding:6px 11px;border-radius:999px;margin-bottom:20px;
}
h1{
  font-size:clamp(36px,4.8vw,58px);font-weight:650;line-height:1.04;
  letter-spacing:-.042em;color:var(--ink);margin-bottom:18px;
}
h1 .line-accent{display:block;color:var(--ink-2)}
h1 .line-accent em{font-style:normal;color:var(--accent-hi)}
.lead{font-size:16px;line-height:1.62;color:var(--ink-2);max-width:52ch;margin-bottom:24px}
.cta-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:20px}
.btn-primary{
  display:inline-flex;align-items:center;gap:8px;
  font-size:13.5px;font-weight:600;letter-spacing:-.01em;
  color:#04150e;background:var(--accent-hi);
  padding:10px 16px;border-radius:10px;
  box-shadow:0 0 0 1px rgba(52,211,153,.45),0 12px 30px -8px rgba(16,185,129,.45);
}
.btn-primary:hover{color:#03110b;background:#4ade80}
.btn-ghost{
  display:inline-flex;align-items:center;gap:7px;
  font-size:13.5px;font-weight:500;color:var(--ink);
  background:var(--surface-2);border:1px solid var(--border-strong);
  padding:10px 15px;border-radius:10px;
}
.btn-ghost:hover{color:var(--ink);background:var(--surface-3);border-color:rgba(255,255,255,.24)}
.hero-note{
  font-size:12.5px;color:var(--ink-3);max-width:54ch;line-height:1.55;
  border-left:2px solid var(--border-strong);padding-left:12px;
}

/* Instrument Panel */
.panel{
  background:var(--surface-1);
  border:1px solid var(--border);
  border-radius:16px;
  padding:22px;
  position:relative;
  min-width:0;
}
.panel-glow{
  background:linear-gradient(180deg,rgba(16,185,129,.05),rgba(13,15,18,1) 42%);
  border-color:rgba(255,255,255,.10);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 24px 56px -24px rgba(0,0,0,.75);
  display:flex;flex-direction:column;justify-content:space-between;gap:18px;
}
.panel-head{
  display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  padding-bottom:14px;border-bottom:1px solid var(--border);
}
.panel-title{font:600 12px/1 var(--mono);letter-spacing:.07em;text-transform:uppercase;color:var(--ink-2)}
.status-chip{
  display:inline-flex;align-items:center;gap:6px;
  font:600 11px/1 var(--mono);letter-spacing:.05em;text-transform:uppercase;
  padding:5px 9px;border-radius:999px;white-space:nowrap;
}
.chip-ok{color:var(--accent-hi);background:var(--accent-soft);border:1px solid var(--accent-border)}
.chip-warn{color:var(--warn-hi);background:var(--warn-soft);border:1px solid var(--warn-border)}
.chip-muted{color:var(--ink-2);background:var(--surface-2);border:1px solid var(--border)}

.money-split{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.money-cell{
  background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:14px;
}
.money-label{font:500 11px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.06em;color:var(--ink-3);margin-bottom:7px}
.money-val{font-size:24px;font-weight:650;letter-spacing:-.03em;line-height:1.1;font-variant-numeric:tabular-nums}
.money-val.paid{color:var(--accent-hi)}
.money-val.refund{color:var(--ink)}
.money-sub{font:400 11.5px/1.3 var(--mono);color:var(--ink-3);margin-top:5px}

/* Escrow Split Bar */
.bar-block{display:flex;flex-direction:column;gap:8px}
.bar-meta{display:flex;justify-content:space-between;align-items:baseline;font-size:12px;color:var(--ink-2);gap:8px;flex-wrap:wrap}
.bar-track{
  height:10px;width:100%;border-radius:999px;overflow:hidden;
  background:var(--surface-3);border:1px solid var(--border);
  display:flex;
}
.bar-paid{
  height:100%;background:linear-gradient(90deg,var(--accent),var(--accent-hi));
  box-shadow:0 0 12px rgba(16,185,129,.5);
}
.bar-refund{height:100%;background:rgba(148,163,184,.24)}
.bar-legend{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font:500 11.5px/1.3 var(--mono);color:var(--ink-3)}
.swatch{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;vertical-align:middle}
.swatch-paid{background:var(--accent-hi)}
.swatch-refund{background:rgba(148,163,184,.45)}

/* KPI 3-grid */
.kpi-grid{
  display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;
}
.kpi{
  background:var(--surface-2);border:1px solid var(--border);border-radius:11px;
  padding:12px 13px;
}
.kpi b{display:block;font-size:26px;font-weight:650;letter-spacing:-.035em;line-height:1.15;font-variant-numeric:tabular-nums}
.kpi span{display:block;font-size:12px;color:var(--ink-2);margin-top:3px}
.kpi.k-ok b{color:var(--accent-hi)}
.kpi.k-warn b{color:var(--warn-hi)}

.fee-strip{
  display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;
  padding-top:12px;border-top:1px solid var(--border);
  font:400 12px/1.4 var(--mono);color:var(--ink-3);
}
.fee-strip strong{color:var(--ink-2);font-weight:600}

/* Section Headers */
.sec{margin-bottom:54px}
.sec-head{
  display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;
  margin-bottom:20px;padding-bottom:14px;border-bottom:1px solid var(--border);
}
.sec-kicker{font:600 11px/1 var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--accent-hi);margin-bottom:6px}
h2{font-size:clamp(22px,2.8vw,28px);font-weight:650;letter-spacing:-.03em;line-height:1.18;color:var(--ink)}
.sec-sub{font-size:13.5px;color:var(--ink-2);max-width:46ch}

/* Batch Timeline */
.timeline{position:relative;display:flex;flex-direction:column;gap:16px;padding-left:28px}
.timeline::before{
  content:"";position:absolute;left:9px;top:24px;bottom:24px;width:1px;
  background:linear-gradient(180deg,var(--accent-border),var(--accent-border) 62%,var(--warn-border));
}
.batch{
  position:relative;background:var(--surface-1);border:1px solid var(--border);
  border-radius:15px;padding:20px 22px;transition:border-color .15s ease;
}
.batch:hover{border-color:var(--border-strong)}
.batch::before{
  content:"";position:absolute;left:-24px;top:24px;width:11px;height:11px;border-radius:50%;
  background:var(--accent-hi);border:2px solid var(--bg);
  box-shadow:0 0 0 3px var(--accent-soft);
}
.batch.halted{border-color:var(--warn-border);background:linear-gradient(180deg,rgba(245,158,11,.04),var(--surface-1) 45%)}
.batch.halted::before{
  background:var(--bg);border:2px solid var(--warn-hi);
  box-shadow:0 0 0 3px var(--warn-soft);
}
.batch-top{
  display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  margin-bottom:14px;
}
.batch-id{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.batch-tag{font:600 12px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--ink)}
.batch-amount{text-align:right;font-variant-numeric:tabular-nums}
.batch-cum{font-size:17px;font-weight:650;letter-spacing:-.02em;color:var(--ink)}
.batch.paid .batch-cum{color:var(--accent-hi)}
.batch.halted .batch-cum{color:var(--warn-hi)}
.batch-delta{font:400 11.5px/1.3 var(--mono);color:var(--ink-3)}

.prose-box{
  background:var(--surface-2);border:1px solid var(--border);
  border-left:2px solid var(--accent);border-radius:10px;
  padding:14px 16px;font:400 14.5px/1.7 var(--mono);color:var(--ink);
  white-space:pre-wrap;overflow-wrap:anywhere;margin-bottom:14px;
}
.batch.halted .prose-box{border-left-color:var(--warn);color:var(--ink-2)}

.batch-meta{
  display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  font:400 12px/1.4 var(--mono);color:var(--ink-3);margin-bottom:10px;
}
.meta-kv{display:flex;gap:16px;flex-wrap:wrap}
.meta-kv span strong{color:var(--ink-2);font-weight:500}

/* Disclosures */
details{
  border-top:1px solid var(--border);margin-top:8px;padding-top:10px;
}
summary{
  cursor:pointer;list-style:none;
  display:flex;align-items:center;justify-content:space-between;gap:10px;
  font:500 13px/1.4 var(--mono);color:var(--accent-hi);
  padding:4px 0;user-select:none;
}
summary::-webkit-details-marker{display:none}
.batch.halted summary{color:var(--warn-hi)}
summary::after{
  content:"+";font:600 15px/1 var(--mono);color:var(--ink-3);
  width:22px;height:22px;border-radius:6px;display:grid;place-items:center;
  background:var(--surface-2);border:1px solid var(--border);flex:none;
}
details[open] summary::after{content:"−";color:var(--ink)}
.inspect-body{margin-top:12px;display:flex;flex-direction:column;gap:12px}
.kv-grid{
  display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;
}
.kv-card{
  background:var(--surface-2);border:1px solid var(--border);border-radius:9px;padding:10px 12px;min-width:0;
}
.kv-k{font:500 10.5px/1 var(--mono);text-transform:uppercase;letter-spacing:.06em;color:var(--ink-3);margin-bottom:5px}
.kv-v{font:400 12px/1.45 var(--mono);color:var(--ink);overflow-wrap:anywhere}
.tok-strip{
  display:flex;flex-wrap:wrap;gap:5px;
  background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:10px;
}
.tok{
  display:inline-flex;align-items:center;gap:5px;
  background:var(--surface-3);border:1px solid var(--border);border-radius:6px;
  padding:3px 7px;font:400 11.5px/1.2 var(--mono);color:var(--ink);
}
.tok i{font-style:normal;color:var(--ink-3);font-size:10px}
pre{
  background:#060708;border:1px solid var(--border);border-radius:10px;
  padding:14px;font:400 11.5px/1.55 var(--mono);color:#c5ccd6;
  white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow-y:auto;
}

/* 2-Col Proof Grid */
.grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
.contract-chip{
  display:block;font:400 12px/1.45 var(--mono);color:var(--ink);
  background:var(--surface-2);border:1px solid var(--border);border-radius:9px;
  padding:9px 12px;overflow-wrap:anywhere;margin:14px 0 16px;
}
.tx-list{display:flex;flex-direction:column;gap:10px}
.tx-row{
  background:var(--surface-2);border:1px solid var(--border);border-radius:11px;
  padding:12px 14px;transition:border-color .15s ease;
}
.tx-row:hover{border-color:var(--border-strong)}
.tx-head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  margin-bottom:6px;
}
.tx-label{font-size:13px;font-weight:600;color:var(--ink)}
.tx-meta{font:400 11.5px/1 var(--mono);color:var(--ink-3)}
.tx-hash{
  display:block;font:400 12px/1.45 var(--mono);color:var(--accent-hi);
  overflow-wrap:anywhere;
}
.tx-hash:hover{text-decoration:underline}

.conservation{
  margin-top:14px;padding:11px 13px;border-radius:10px;
  background:var(--accent-soft);border:1px solid var(--accent-border);
  font:500 12px/1.45 var(--mono);color:var(--accent-hi);
}

/* Watcher Ledger Rail */
.watcher-rail{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;
  margin:14px 0 16px;
}
.w-step{
  background:var(--surface-2);border:1px solid var(--border);border-radius:9px;
  padding:9px 10px;min-width:0;
}
.w-step.hit{border-color:var(--accent-border);background:var(--accent-soft)}
.w-step b{display:block;font:600 12px/1.2 var(--mono);color:var(--ink)}
.w-step.hit b{color:var(--accent-hi)}
.w-step span{display:block;font-size:11px;color:var(--ink-3);margin-top:3px;line-height:1.3}

/* Policy Comparison */
.compare-bars{display:flex;flex-direction:column;gap:14px;margin:18px 0 22px}
.cbar-row{
  background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:14px 16px;
}
.cbar-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:9px}
.cbar-name{font-size:13.5px;font-weight:600;color:var(--ink)}
.cbar-val{font:600 13px/1 var(--mono);color:var(--ink-2)}
.cbar-val.good{color:var(--accent-hi)}
.cbar-val.risk{color:var(--warn-hi)}
.cbar-track{height:8px;background:var(--surface-3);border-radius:999px;overflow:hidden}
.cbar-fill-risk{height:100%;width:100%;background:linear-gradient(90deg,rgba(245,158,11,.55),var(--warn))}
.cbar-fill-good{height:100%;background:linear-gradient(90deg,var(--accent),var(--accent-hi));min-width:10px}

.tbl-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:11px;margin-bottom:12px}
table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
th{
  text-align:left;font:600 11px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.06em;
  color:var(--ink-3);background:var(--surface-2);padding:10px 12px;border-bottom:1px solid var(--border);
}
td{padding:10px 12px;border-bottom:1px solid var(--border);color:var(--ink-2)}
tr:last-child td{border-bottom:none}
td.col-key{font-family:var(--mono);color:var(--ink);font-size:12.5px}
td.col-num,th.col-num{text-align:right;font-family:var(--mono)}
td.col-good{color:var(--accent-hi)}
td.col-warn{color:var(--warn-hi)}

/* Terminal Verify Card */
.term{
  background:#060708;border:1px solid var(--border-strong);border-radius:14px;overflow:hidden;
  margin-bottom:16px;
}
.term-bar{
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  padding:10px 14px;background:var(--surface-2);border-bottom:1px solid var(--border);
}
.term-dots{display:flex;gap:6px}
.term-dots i{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.14);display:block}
.term-cmd{
  padding:16px 18px;font:500 13.5px/1.6 var(--mono);color:var(--accent-hi);
  overflow-wrap:anywhere;
}
.term-cmd span{color:var(--ink-3);user-select:none;margin-right:8px}
.check-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:16px}
.check-card{
  background:var(--surface-2);border:1px solid var(--border);border-radius:11px;padding:13px 14px;
}
.check-card strong{display:block;font-size:13px;font-weight:600;color:var(--ink);margin-bottom:4px}
.check-card p{font-size:12.5px;color:var(--ink-2);line-height:1.5}
.footnote{font-size:12.5px;color:var(--ink-3);line-height:1.6}

.site-foot{
  margin-top:40px;padding-top:20px;border-top:1px solid var(--border);
  display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;
  font:400 12px/1.5 var(--mono);color:var(--ink-3);
}

@media(max-width:920px){
  .hero{grid-template-columns:1fr;gap:20px}
  .grid-2{grid-template-columns:1fr}
  .check-grid{grid-template-columns:1fr}
  .top-nav{display:none}
}
@media(max-width:560px){
  .wrap{padding:26px 16px 64px}
  .topbar-inner{padding:0 16px}
  .brand-sep,.net-pill{display:none}
  .panel{padding:16px}
  .money-split{grid-template-columns:1fr}
  .kpi-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
  .kpi{padding:10px 9px}
  .kpi b{font-size:21px}
  .kpi span{font-size:11px}
  .timeline{padding-left:22px}
  .batch{padding:16px}
  .batch::before{left:-18px}
  .watcher-rail{grid-template-columns:repeat(2,minmax(0,1fr))}
  .cta-row{flex-direction:column;align-items:stretch}
  .btn-primary,.btn-ghost{justify-content:center}
}
"""

LOGO_SVG = (
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">'
    '<path d="M2.5 4.25h11M2.5 8h7.5M2.5 11.75h4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'
    '<circle cx="12.5" cy="10.75" r="2.25" fill="currentColor"/>'
    '</svg>'
)

batch_cards = []
for row in rows:
    b = row['batch']
    paid = 'binding' in row
    cls = 'paid' if paid else 'halted'
    prev_s = int(b['previous'])
    amt_s = int(b['amount'])
    delta_s = amt_s - prev_s if paid else 0
    badge = (
        '<span class="status-chip chip-ok"><span class="dot"></span>Signed &amp; ACKed</span>'
        if paid
        else '<span class="status-chip chip-warn"><span class="dot dot-warn"></span>Interrupted · No Signature</span>'
    )
    cum_label = (
        f'{xlm(amt_s)} XLM cumulative'
        if paid
        else '0.000 XLM delta · Halted'
    )
    delta_label = (
        f'+{xlm(delta_s)} XLM ({delta_s:,} stroops)'
        if paid
        else f'{b["units"]} offered tokens · unsigned'
    )
    out = b.get('output') or {}
    ids = out.get('ids') or []
    pieces = out.get('pieces') or []
    tok_html = ''
    if ids and pieces and len(ids) == len(pieces):
        chips = []
        for tid, piece in zip(ids, pieces):
            vis = piece.replace('\n', '↵').replace(' ', '·')
            chips.append(f'<span class="tok"><i>{tid}</i>{esc(vis)}</span>')
        tok_html = (
            '<div><div class="kv-k" style="margin-bottom:6px">Verified Qwen2.5 Token IDs ('
            + str(len(ids))
            + ')</div><div class="tok-strip">'
            + ''.join(chips)
            + '</div></div>'
        )
    kv_cards = [
        ('SHA-256 Digest', esc(b['digest'])),
        ('Cumulative Authorization', f'{amt_s:,} stroops ({xlm(amt_s)} XLM)' if paid else 'Not signed (prior 500,000 stroops stands)'),
    ]
    if paid:
        kv_cards.append(('Ed25519 Binding Sig', esc(short_hex(row['binding'], 18, 12))))
        kv_cards.append(('Soroban Voucher Sig', esc(short_hex(row['payload']['signature'], 18, 12))))
    else:
        kv_cards.append(('Settlement Impact', '0 stroops added · excluded from final close'))
        kv_cards.append(('Challenge Realm', 'tokenflow.local · never acknowledged'))
    kv_html = ''.join(
        f'<div class="kv-card"><div class="kv-k">{k}</div><div class="kv-v">{v}</div></div>'
        for k, v in kv_cards
    )
    summary_label = (
        'Inspect signed ACK, token IDs &amp; raw proof'
        if paid
        else 'Inspect unaccepted offer &amp; token IDs'
    )
    batch_cards.append(
        f'<article class="batch {cls}">'
        f'<div class="batch-top">'
        f'<div class="batch-id">'
        f'<span class="batch-tag">Batch {b["index"]:02d} · {b["units"]} tokens</span>'
        f'{badge}'
        f'</div>'
        f'<div class="batch-amount">'
        f'<div class="batch-cum">{cum_label}</div>'
        f'<div class="batch-delta">{delta_label}</div>'
        f'</div>'
        f'</div>'
        f'<div class="prose-box">{esc(b["text"])}</div>'
        f'<div class="batch-meta">'
        f'<div class="meta-kv">'
        f'<span>digest <strong>{esc(short_hex(b["digest"], 12, 8))}</strong></span>'
        f'<span>tokens <strong>{len(ids) if ids else b["units"]}</strong></span>'
        f'<span>eof <strong>{"true" if out.get("eof") else "false"}</strong></span>'
        f'</div>'
        f'<span>{"Ed25519 verified" if paid else "unsigned offer"}</span>'
        f'</div>'
        f'<details><summary>{summary_label}</summary>'
        f'<div class="inspect-body">'
        f'<div class="kv-grid">{kv_html}</div>'
        f'{tok_html}'
        f'<pre>{esc(json.dumps(row, indent=2))}</pre>'
        f'</div></details>'
        f'</article>'
    )

story_tx_rows = []
story_meta = [
    ('01 · Contract Upload', 'Reported upload ID only'),
    ('02 · Open Channel', '1.000 XLM escrowed'),
    ('03 · Close &amp; Refund', '0.050 paid · 0.950 refunded'),
]
for (label, note), t in zip(story_meta, r['transactions']):
    story_tx_rows.append(
        f'<div class="tx-row">'
        f'<div class="tx-head">'
        f'<span class="tx-label">{label}</span>'
        f'<span class="tx-meta">Ledger {t["ledger"]:,} · fee {xlm(t["fee"], 7)} XLM · {note}</span>'
        f'</div>'
        f'<a class="tx-hash" href="https://stellar.expert/explorer/testnet/tx/{t["id"]}" rel="noreferrer">{t["id"]} ↗</a>'
        f'</div>'
    )

watch_tx_rows = []
watch_meta = [
    ('01 · Buyer Initiates Close', 'Ledger 6,506,634 · starts deadline window'),
    ('02 · Watcher Settles 0.075 XLM', 'Ledger 6,506,635 · 15 ledgers before expiry'),
    ('03 · Buyer Claims 0.925 XLM Refund', 'Ledger 6,506,652 · after deadline 6,506,650'),
]
for (label, note), t in zip(watch_meta, w['transactions'][2:]):
    watch_tx_rows.append(
        f'<div class="tx-row">'
        f'<div class="tx-head">'
        f'<span class="tx-label">{label}</span>'
        f'<span class="tx-meta">{note}</span>'
        f'</div>'
        f'<a class="tx-hash" href="https://stellar.expert/explorer/testnet/tx/{t["id"]}" rel="noreferrer">{t["id"]} ↗</a>'
        f'</div>'
    )

policy_rows = []
for key, vals in agg.items():
    ex_int = int(vals['excess'])
    unpaid = int(vals['unpaid'])
    ex_cls = 'col-warn' if ex_int > 0 else 'col-good'
    un_cls = 'col-warn' if unpaid > 0 else ''
    policy_rows.append(
        f'<tr>'
        f'<td class="col-key">{esc(key)}</td>'
        f'<td class="col-num">{vals["n"]}</td>'
        f'<td class="col-num {ex_cls}">{ex_int:,} ({xlm(ex_int)} XLM)</td>'
        f'<td class="col-num {un_cls}">{unpaid}</td>'
        f'<td class="col-num">{vals["medianMs"]:.2f} ms</td>'
        f'</tr>'
    )

doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<title>TokenFlow · Interruption Settlement Proof</title>
<style>{CSS}</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      <div class="brand-mark">{LOGO_SVG}</div>
      <span class="brand-name">TokenFlow</span>
      <span class="brand-sep">/</span>
      <span class="net-pill"><span class="dot"></span>Stellar Testnet · Protocol {r['network']['protocolVersion']}</span>
    </div>
    <nav class="top-nav" aria-label="Sections">
      <a href="#problem">Problem &amp; Solution</a>
      <a href="#ack">ACK Chain</a>
      <a href="#onchain">On-Chain</a>
      <a href="#watch">Watcher</a>
      <a href="#policy">Policy</a>
      <a href="#verify">Verify</a>
      <a class="nav-dash" href="http://127.0.0.1:3064/dashboard">Live Dashboard ↗</a>
    </nav>
  </div>
</header>

<main class="wrap">
  <section class="hero">
    <div class="hero-copy">
      <div class="eyebrow"><span class="dot"></span>Built on Stellar · Designed for the Agentic Economy</div>
      <h1>Pay for the output.<span class="line-accent">Not the <em>interruption.</em></span></h1>
      <p style="font-size:15.5px;font-weight:500;color:var(--ink);margin-bottom:10px;max-width:54ch">Pay for the intelligence you receive, not the output you never get.</p>
      <p class="lead">AI streams can fail, connections can drop, and requests can be interrupted. TokenFlow introduces interruption-safe, usage-based payments on Stellar, where AI agents and inference providers settle payments in verified, acknowledged batches rather than relying on maximum upfront authorization. When a stream stops, only acknowledged output is eligible for payment, and unused funds are returned to the buyer.</p>
      <div class="cta-row">
        <a class="btn-primary" href="http://127.0.0.1:3064/dashboard">Explore TokenFlow ↗</a>
        <a class="btn-ghost" href="#ack">View Testnet Proof ↓</a>
        <a class="btn-ghost" href="https://stellar.expert/explorer/testnet/tx/{close_tx['id']}" rel="noreferrer">Verify close tx ↗</a>
      </div>
      <p class="hero-note">Recorded {esc(model_label)} session ({esc(session_short)}): {total_gen} tokens generated, {total_ack} acknowledged across {signed_batches} signed batches × 25 tokens × 0.001 XLM. Provider risks at most one unpaid offered batch.</p>
    </div>

    <aside class="panel panel-glow" aria-label="Settlement summary">
      <div class="panel-head">
        <span class="panel-title">Live Testnet Proof · {total_gen} Gen / {total_ack} Paid</span>
        <span class="status-chip chip-ok"><span class="dot"></span>Confirmed · Ledger {close_tx['ledger']:,}</span>
      </div>

      <div class="money-split">
        <div class="money-cell">
          <div class="money-label">Settled to Provider</div>
          <div class="money-val paid">{xlm(payout_stroops)} XLM</div>
          <div class="money-sub">{payout_stroops:,} stroops · {paid_pct:.1f}% of escrow</div>
        </div>
        <div class="money-cell">
          <div class="money-label">Refunded to Buyer</div>
          <div class="money-val refund">{xlm(refund_stroops)} XLM</div>
          <div class="money-sub">{refund_stroops:,} stroops · {refund_pct:.1f}% returned</div>
        </div>
      </div>

      <div class="bar-block">
        <div class="bar-meta">
          <span>Escrow conservation</span>
          <span class="mono">1.000 XLM deposited · 0.000 remaining</span>
        </div>
        <div class="bar-track" role="img" aria-label="5 percent settled to provider, 95 percent refunded to buyer">
          <div class="bar-paid" style="width:{paid_pct:.2f}%"></div>
          <div class="bar-refund" style="width:{refund_pct:.2f}%"></div>
        </div>
        <div class="bar-legend">
          <span><i class="swatch swatch-paid"></i>Paid {xlm(payout_stroops)} XLM</span>
          <span><i class="swatch swatch-refund"></i>Refunded {xlm(refund_stroops)} XLM</span>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi"><b>{total_gen}</b><span>Generated</span></div>
        <div class="kpi k-ok"><b>{total_ack}</b><span>Acknowledged</span></div>
        <div class="kpi k-warn"><b>{total_unack}</b><span>Unacknowledged</span></div>
      </div>

      <div class="fee-strip">
        <span>Network fees (separate from cap)</span>
        <strong>{xlm(total_fees_stroops, 7)} test XLM</strong>
      </div>
    </aside>
  </section>

  <section class="sec" id="problem">
    <div class="sec-head">
      <div>
        <div class="sec-kicker">00 · Why TokenFlow Exists</div>
        <h2>The streaming payment mismatch — and how we bound it</h2>
      </div>
      <p class="sec-sub">Built for autonomous agents and AI inference APIs where streams can drop, stall, or be canceled mid-response.</p>
    </div>
    <div class="grid-2">
      <div class="panel" style="border-color:var(--warn-border);background:linear-gradient(180deg,rgba(245,158,11,.045),var(--surface-1) 42%)">
        <div class="panel-head">
          <span class="panel-title" style="color:var(--warn-hi)">The Problem</span>
          <span class="status-chip chip-warn">Unbounded Exposure</span>
        </div>
        <h3 style="font-size:19px;font-weight:650;letter-spacing:-.025em;margin:16px 0 8px;color:var(--ink)">Interrupted AI streams break both prepay and postpay.</h3>
        <p style="font-size:13.5px;color:var(--ink-2);margin-bottom:14px">Interrupted AI streams can leave buyers paying for unacknowledged output and providers exposed to unpaid work:</p>
        <div class="tx-list">
          <div class="tx-row" style="border-left:2px solid var(--warn)">
            <div class="tx-label" style="color:var(--warn-hi);font-size:12px;font-family:var(--mono);text-transform:uppercase;margin-bottom:4px">Advance Max Authorization</div>
            <p style="font-size:12.5px;color:var(--ink-2)">Buyer signs the full 1.000 XLM cap up front. If the stream stops after 50 tokens, a maximum fallback can exceed acknowledged usage by 95%.</p>
          </div>
          <div class="tx-row" style="border-left:2px solid rgba(245,158,11,.5)">
            <div class="tx-label" style="font-size:12px;font-family:var(--mono);text-transform:uppercase;margin-bottom:4px">Pay-After-Completion</div>
            <p style="font-size:12.5px;color:var(--ink-2)">Waiting until end-of-stream leaves the provider generating an entire response with zero cryptographic claim if the client disappears.</p>
          </div>
        </div>
      </div>
      <div class="panel" style="border-color:var(--accent-border);background:linear-gradient(180deg,rgba(16,185,129,.05),var(--surface-1) 42%)">
        <div class="panel-head">
          <span class="panel-title" style="color:var(--accent-hi)">The Solution</span>
          <span class="status-chip chip-ok">Bounded Batch ACKs</span>
        </div>
        <h3 style="font-size:19px;font-weight:650;letter-spacing:-.025em;margin:16px 0 8px;color:var(--ink)">Intelligent payments that stop when inference stops.</h3>
        <p style="font-size:13.5px;color:var(--ink-2);margin-bottom:14px">TokenFlow introduces a new approach to AI micropayments using Stellar payment channels. Instead of authorizing the maximum cost of a request upfront, users authorize payments incrementally as they acknowledge batches of generated output. Each acknowledgment creates a verifiable payment commitment, allowing the provider to settle earned funds while the buyer recovers the unused deposit.</p>
        <div class="tx-list">
          <div class="tx-row"><div class="tx-label">01 · Single Soroban Escrow Deposit</div><p style="font-size:12.5px;color:var(--ink-2);margin-top:3px">Buyer escrows 1.000 XLM once with a strict spend cap. All batch increments run off-chain via signed cumulative vouchers.</p></div>
          <div class="tx-row"><div class="tx-label">02 · Cryptographic Batch Verification</div><p style="font-size:12.5px;color:var(--ink-2);margin-top:3px">Provider offers &le; 25 tokens at a time. Client verifies token IDs and SHA-256 text digest before signing the next cumulative increment (0.025 &rarr; 0.050 XLM).</p></div>
          <div class="tx-row"><div class="tx-label">03 · Interruption-Safe Close &amp; Refund</div><p style="font-size:12.5px;color:var(--ink-2);margin-top:3px">Stop anytime: the channel settles the highest valid ACK on chain (0.050 XLM paid, 0.950 XLM refunded). Provider risks at most one unpaid batch.</p></div>
        </div>
      </div>
    </div>
  </section>

  <section class="sec" id="ack">
    <div class="sec-head">
      <div>
        <div class="sec-kicker">01 · Cryptographic Batch Ledger</div>
        <h2>Follow the acknowledgments</h2>
      </div>
      <p class="sec-sub">Each batch binds exact token IDs, UTF-8 text digest, and cumulative voucher stroops with dual Ed25519 signatures before the next batch is generated.</p>
    </div>
    <div class="timeline">
      {''.join(batch_cards)}
    </div>
  </section>

  <section class="sec">
    <div class="grid-2">
      <div class="panel" id="onchain">
        <div class="panel-head">
          <span class="panel-title">02 · On-Chain Record</span>
          <span class="status-chip chip-ok">Qwen2.5 Session</span>
        </div>
        <code class="contract-chip">{esc(r['terms']['channel'])}</code>
        <div class="tx-list">
          {''.join(story_tx_rows)}
        </div>
        <div class="conservation">Verified transfer conservation: 1.0000000 XLM escrowed → 0.0500000 provider + 0.9500000 buyer · channel balance 0</div>
      </div>

      <div class="panel" id="watch">
        <div class="panel-head">
          <span class="panel-title">03 · Gateway Offline · Fixture</span>
          <span class="status-chip chip-muted">Independent Watcher</span>
        </div>
        <p style="font-size:13.5px;color:var(--ink-2);margin-top:14px">Three deterministic batches. While the gateway stayed offline, the buyer initiated unilateral close at ledger 6,506,634. An independent watcher settled 0.075 XLM one ledger later — 15 ledgers before deadline — and the buyer recovered 0.925 XLM. Controlled test only.</p>
        <code class="contract-chip">{esc(w['terms']['channel'])}</code>
        <div class="watcher-rail">
          <div class="w-step"><b>6,506,634</b><span>Buyer initiates close</span></div>
          <div class="w-step hit"><b>6,506,635</b><span>Watcher settles 0.075</span></div>
          <div class="w-step"><b>6,506,650</b><span>Waiting deadline</span></div>
          <div class="w-step hit"><b>6,506,652</b><span>Buyer refunds 0.925</span></div>
        </div>
        <div class="tx-list">
          {''.join(watch_tx_rows)}
        </div>
      </div>
    </div>
  </section>

  <section class="sec" id="policy">
    <div class="panel">
      <div class="sec-head" style="margin-bottom:0;border-bottom:none;padding-bottom:0">
        <div>
          <div class="sec-kicker">04 · Exposure Analysis</div>
          <h2>What if the buyer authorized the maximum?</h2>
        </div>
        <span class="status-chip chip-muted">48 Local Observations</span>
      </div>
      <p style="font-size:14px;color:var(--ink-2);margin-top:12px;max-width:74ch">Under an advance maximum fallback, authorization can remain at the full 1.000 XLM cap if a stream breaks before a final signature. This recorded run authorized only 0.050 XLM. The harness below models a documented policy locally; it measures no upstream service or actual overcharge.</p>

      <div class="compare-bars">
        <div class="cbar-row">
          <div class="cbar-top">
            <span class="cbar-name">Reference advance maximum fallback</span>
            <span class="cbar-val risk">1.000 XLM exposed (100%)</span>
          </div>
          <div class="cbar-track"><div class="cbar-fill-risk"></div></div>
        </div>
        <div class="cbar-row">
          <div class="cbar-top">
            <span class="cbar-name">TokenFlow acknowledged batch billing (recorded run)</span>
            <span class="cbar-val good">{xlm(payout_stroops)} XLM authorized ({paid_pct:.1f}%) · {xlm(refund_stroops)} XLM never signed over</span>
          </div>
          <div class="cbar-track"><div class="cbar-fill-good" style="width:{paid_pct:.2f}%"></div></div>
        </div>
      </div>

      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Scenario / Policy</th>
              <th class="col-num">Runs</th>
              <th class="col-num">Excess Auth</th>
              <th class="col-num">Unpaid Tokens</th>
              <th class="col-num">Median Local</th>
            </tr>
          </thead>
          <tbody>
            {''.join(policy_rows)}
          </tbody>
        </table>
      </div>

      <details>
        <summary>Local policy harness · 48 observations (raw aggregate JSON)</summary>
        <div class="inspect-body">
          <p class="footnote">Six repeats per policy and scenario. Median local time in milliseconds, excess authorization in stroops, unpaid delivery in tokens. Fees and inference excluded. The interruption case stops at 25 acknowledged tokens, earlier than the 50-token recording.</p>
          <pre>{esc(json.dumps(agg, indent=2))}</pre>
        </div>
      </details>
    </div>
  </section>

  <section class="sec" id="verify">
    <div class="panel">
      <div class="sec-head" style="margin-bottom:18px">
        <div>
          <div class="sec-kicker">05 · Independent Verification</div>
          <h2>Reproduce the receipt offline</h2>
        </div>
        <span class="status-chip chip-ok">Node 26.14.0 · Stellar JS SDK 17.5.0</span>
      </div>

      <div class="term">
        <div class="term-bar">
          <div class="term-dots"><i></i><i></i><i></i></div>
          <span class="mono" style="font-size:11.5px;color:var(--ink-3)">candidate root · zero wallet · offline replay</span>
        </div>
        <div class="term-cmd"><span>$</span>(cd verify &amp;&amp; npm ci --ignore-scripts) &amp;&amp; node verify/validate.mjs</div>
      </div>

      <div class="check-grid">
        <div class="check-card">
          <strong>Dual Ed25519 Signatures</strong>
          <p>Recomputes SHA-256 content digests, token ID bindings, and Soroban channel voucher commitments.</p>
        </div>
        <div class="check-card">
          <strong>Archived RPC Envelopes</strong>
          <p>Verifies open and close transaction hashes, source signers, and native contract transfer events.</p>
        </div>
        <div class="check-card">
          <strong>Exact Stroop Conservation</strong>
          <p>Confirms buyer refund, provider payout, zero residual escrow balance, and separate network fees.</p>
        </div>
      </div>

      <p class="footnote">Checks signed ACKs, voucher amounts, opening and closing transaction signatures, archived transfers and recorded balance arithmetic. Upload records and original WASM are withheld for build-path privacy. Of the story fees, {xlm(upload_fee_stroops, 7)} XLM is the reported upload fee. An archive alone cannot establish consensus. Explorer links require internet access.</p>
    </div>
  </section>

  <footer class="site-foot">
    <span>TokenFlow · Interruption-safe metered AI inference on Stellar Soroban</span>
    <span>Static zero-JS replay · CSP default-src &apos;none&apos; · Stellar Testnet only</span>
  </footer>
</main>
</body>
</html>
"""

pathlib.Path('static/index.html').write_text(doc)
print('Wrote static/index.html', len(doc), 'bytes')
