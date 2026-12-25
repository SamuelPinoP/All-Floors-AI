# games.py <preview name> [title] : unpack a game for one of the test worlds into games/<name>
import sys, json, zipfile, io, shutil, pathlib
sys.path.insert(0,'/work/all-floors-ai/backend')
from app.engines.game_export import export_game, GameOptions
name=sys.argv[1]; title=sys.argv[2] if len(sys.argv)>2 else name.title()
pv=json.load(open(f'previews/{name}.json'))
lm=pv.get('landmark') or {}
goal=lm.get('object_id') or next((o['id'] for o in pv['objects'] if o['kind']=='building'),None)
z=export_game({'id':'p_'+name,'preview':pv},GameOptions(title=title,author='the owner',about='Somewhere in this valley stands a very old tree. Can you find it?',goal=goal),pathlib.Path('/work/all-floors-ai/frontend/dist/game'),None)
d=pathlib.Path('games')/name; shutil.rmtree(d,ignore_errors=True); d.mkdir(parents=True); zipfile.ZipFile(io.BytesIO(z)).extractall(d); print(name,len(z),goal)
