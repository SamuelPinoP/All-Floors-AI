import sys, json, time
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0,'/work/all-floors-ai/backend')
PROMPTS={
 'alpine':"Generate a remote alpine valley at dawn with steep snow-capped peaks, a clear river, a dense pine forest and no roads or buildings.",
 'coastal':"Create a 600m modern coastal city at sunset with 12 residential buildings, a river, roads, streetlights, palm trees and vehicles.",
 'neon':"Create an 800m cyberpunk city at night with a river, 12 futuristic buildings, magenta and cyan neon signs, 8 vehicles, 24 streetlights, vending machines and trees.",
 'island':"Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.",
 'canyon':"Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon floor, sparse dry vegetation and no buildings or roads.",
 'village':"Create a small village in green hills on a clear day with 8 cottages, a forest of broadleaf trees, a lake, benches and a road.",
}
def one(item):
    k,p=item
    from app.orchestrator.heuristic import heuristic_blueprint as g; from app.schemas import EnvironmentBlueprint; f=lambda p: EnvironmentBlueprint.model_validate(g(p))
    from app.engines.blockout import build_preview
    t=time.time(); bp=f(p); pv=build_preview(bp); d=pv if isinstance(pv,dict) else pv.model_dump()
    json.dump(d,open(f'/work/render/previews/{k}.json','w')); return k,round(time.time()-t,2),d['stats'].get('object_count')
if __name__=='__main__':
    ks=sys.argv[1:] or list(PROMPTS)
    with ProcessPoolExecutor(4) as ex:
        for r in ex.map(one,[(k,PROMPTS[k]) for k in ks]): print(r)
