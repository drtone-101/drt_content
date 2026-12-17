import pathlib
src = pathlib.Path(__file__).parent / 'src'
t = (src/'template.html').read_text()
for k, f in [('/*FONTFACE*/','fontface.css'),('/*STYLE*/','style.css'),('/*CORE*/','core.js'),('/*SEED*/','seed.js'),('/*UI*/','ui.js')]:
    t = t.replace(k, (src/f).read_text())
out = pathlib.Path(__file__).parent; out.mkdir(parents=True, exist_ok=True)
(out/'content-hub.html').write_text(t)
print(len(t))
