import sys, json, time
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0,'/work/all-floors-ai/backend'); sys.path.insert(0,'/work/render')
from gen_wg import PROMPTS
PROMPTS={**PROMPTS,'winter':"A cozy snowy village at Christmas with 10 cottages, a church, pine trees, a road with streetlights and a frozen lake.",
 'stormy':"A fishing village on a stormy coast with a lighthouse, 8 houses and a road."}
def one(item):
    k,p=item
    from app.orchestrator.heuristic import heuristic_blueprint as g; from app.schemas import EnvironmentBlueprint
    from app.engines.blockout import build_preview
    t=time.time(); pv=build_preview(EnvironmentBlueprint.model_validate(g(p))); d=pv if isinstance(pv,dict) else pv.model_dump()
    json.dump(d,open(f'/work/render/previews/{k}{"" if k in ("winter","stormy") else "2"}.json','w')); s=d['objects']; h=[o for o in s if o['kind']=='building'][:3]
    return k,round(time.time()-t,2),len(s),[(o['label'],[round(v) for v in o['position']]) for o in h],d['terrain']['hydrology']['mask_summary']['snow_fraction']
if __name__=='__main__':
    ks=sys.argv[1:] or list(PROMPTS)
    with ProcessPoolExecutor(4) as ex:
        for r in ex.map(one,[(k,PROMPTS[k]) for k in ks]): print(r)
