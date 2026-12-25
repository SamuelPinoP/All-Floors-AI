"""Worlds with buildings of every kind, some with several seeds, for the audit."""
import sys, json, time, os
from concurrent.futures import ProcessPoolExecutor
REPO=os.environ.get('REPO','/work/all-floors-ai'); OUT=os.environ.get('OUT','/work/render/aud')
sys.path.insert(0,REPO+'/backend')
P={
 'coastcity':"Create a 600m modern coastal city at sunset with 12 residential buildings, a river, roads, streetlights, palm trees and vehicles.",
 'neon':"Create an 800m cyberpunk city at night with a river, 12 futuristic buildings, magenta and cyan neon signs, 8 vehicles, 24 streetlights, vending machines and trees.",
 'village':"Create a small village in green hills on a clear day with 8 cottages, a forest of broadleaf trees, a lake, benches and a road.",
 'winter':"A cozy snowy village at Christmas with 10 cottages, a church, pine trees, a road with streetlights and a frozen lake.",
 'stormy':"A fishing village on a stormy coast with a lighthouse, 8 houses and a road.",
 'beach':"A sandy beach with 6 beach houses by the sea, palm trees and a path.",
 'desert':"A desert canyon town with 10 adobe houses, a dusty road and dry trees at dusk.",
 'canyonhut':"A wide canyon with 5 cabins scattered over the rocks and a river.",
 'alpinetown':"An alpine mountain village with 12 chalets on steep slopes, pine forest and a road.",
 'mountaincity':"A modern city with 20 towers in the mountains, roads, streetlights and cars.",
 'island':"A tropical island with 8 villas, a lake, palm trees and a road.",
 'mountisland':"A mountainous island with a harbor town of 14 houses and roads.",
 'plateau':"An industrial complex with 9 factories and warehouses on a plateau, roads and trucks.",
 'flatcity':"A big flat downtown with 30 skyscrapers, wide roads, cars and streetlights at noon.",
 'valley':"A quiet valley with a farm, 5 houses, fields, a river and a road.",
 'ruins':"A post-apocalyptic ruined town with 12 buildings, dead trees and wrecked cars.",
 'fantasy':"A medieval fantasy village with 15 houses, a tavern, a green and a forest.",
 'lakeside':"A lakeside town with 10 houses around a big lake in autumn.",
}
def one(item):
    k,seed=item
    from app.orchestrator.heuristic import heuristic_blueprint as g; from app.schemas import EnvironmentBlueprint
    from app.engines.blockout import build_preview
    b=g(P[k])
    if seed: b['terrain']['seed']=(b['terrain']['seed']+seed*7919)%1000000
    bp=EnvironmentBlueprint.model_validate(b); pv=build_preview(bp)
    n=f'{k}-{seed}' if seed else k
    json.dump(pv,open(f'{OUT}/{n}.json','w'))
    return n,bp.terrain.preset,bp.terrain.size_m,bp.buildings.style,sum(o['kind']=='building' for o in pv['objects'])
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True); seeds=range(int(sys.argv[1])); ks=sys.argv[2:] or list(P)
    with ProcessPoolExecutor(4) as ex:
        for r in ex.map(one,[(k,s) for k in ks for s in seeds]): print(*r)
