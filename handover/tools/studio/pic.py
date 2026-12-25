import sys
from weasyprint import HTML, html as h
import pypdfium2 as p
orig = h.handle_svg
def handle(element, box, get, base):
    c = box.style['color']; r = [round(max(0, min(1, x)) * 255) for x in c.to('srgb').coordinates[:3]]
    v = '#%02x%02x%02x' % tuple(r)
    for e in element.iter():
        for k in ('fill', 'stroke', 'stop-color'):
            if e.get(k) == 'currentColor': e.set(k, v)
    return orig(element, box, get, base)
h.HTML_HANDLERS['{http://www.w3.org/2000/svg}svg'] = handle
pdf = HTML(sys.argv[1]).write_pdf()
p.PdfDocument(pdf)[0].render(scale=96/72).to_pil().convert("RGB").save(sys.argv[2])
