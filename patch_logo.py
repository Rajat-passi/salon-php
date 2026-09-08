from PIL import Image, ImageOps
from pathlib import Path
src=Image.open('/mnt/data/54c1e4a3-24f6-43b1-80d0-4fb25c01328d.png').convert('RGB')
# Trim only accidental edge whitespace while preserving full logo artwork.
bbox=ImageOps.invert(src).getbbox()
if bbox:
    src=src.crop(bbox)

root=Path('/mnt/data/work_miri')
imgdir=root/'images'
# Preserve the project's existing logo slot dimensions, but render the new brand sharply.
variants={
 'logo.png':(167,76),
 'logo2x.png':(334,152),
 'logo-dark.png':(167,76),
 'logo-dark2x.png':(334,152),
 'logo-small.png':(167,76),
 'logo-small2x.png':(334,152),
 'logo-dark-small.png':(167,76),
 'logo-dark-small2x.png':(334,152),
 'logo.jpeg':(167,76),
}
for name,(W,H) in variants.items():
    # White canvas is intentional: the supplied corporate logo is designed for light/white branding surfaces.
    canvas=Image.new('RGB',(W,H),'white')
    target_w=W-8; target_h=H-8
    scale=min(target_w/src.width,target_h/src.height)
    r=src.resize((max(1,round(src.width*scale)),max(1,round(src.height*scale))),Image.Resampling.LANCZOS)
    canvas.paste(r,((W-r.width)//2,(H-r.height)//2))
    out=imgdir/name
    if out.suffix.lower()=='.jpeg': canvas.save(out,'JPEG',quality=96,optimize=True)
    else: canvas.save(out,'PNG',optimize=True)

# Login logo slot: crisp version with a little more horizontal presence.
W,H=284,112
canvas=Image.new('RGB',(W,H),'white')
scale=min((W-12)/src.width,(H-12)/src.height)
r=src.resize((round(src.width*scale),round(src.height*scale)),Image.Resampling.LANCZOS)
canvas.paste(r,((W-r.width)//2,(H-r.height)//2))
canvas.save(root/'assets/images/miri-login-logo.png','PNG',optimize=True)
