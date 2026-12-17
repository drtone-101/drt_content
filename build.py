import pathlib
# Builds the single-page web app served by the Next.js app at "/" (public/index.html).
root = pathlib.Path(__file__).parent
src = root / 'src'
t = (src/'template.html').read_text()
for k, f in [('/*FONTFACE*/','fontface.css'),('/*STYLE*/','style.css'),('/*CORE*/','core.js'),('/*UI*/','ui.js'),('/*REMOTE*/','remote.js')]:
    t = t.replace(k, (src/f).read_text())
out = root / 'public'; out.mkdir(parents=True, exist_ok=True)
(out/'index.html').write_text(t)
print(len(t))
