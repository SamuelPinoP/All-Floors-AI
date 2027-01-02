import sys, json, random
sys.path.insert(0,'$REPO/backend')
from app.services import enemy_designs as e
json.dump([e._design(e.Recipe(),p,p.name)["thing"] for p in e._PLANS], open('$LAB/render/previews/foes16.json','w'))
print(len(e._PLANS))
