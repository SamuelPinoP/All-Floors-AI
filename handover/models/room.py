"""How many tokens a chat request takes in fresh worlds, with the model's own tokenizer."""
import sys,json,subprocess,tempfile; sys.path.insert(0,'/work/all-floors-ai/backend')
from app.orchestrator.heuristic import heuristic_blueprint
from app.engines.blockout import build_preview
from app.schemas import EnvironmentBlueprint
from app.orchestrator.normalize import normalize_blueprint
from app.llm.edit_prompts import edit_messages, compact_scene_summary
T='/tmp/lcp/build/bin/llama-tokenize'; V='/tmp/lcp/x/llama_cpp_python-0.3.38/vendor/llama.cpp/models/ggml-vocab-qwen35.gguf'
def n(t):
    with tempfile.NamedTemporaryFile('w',suffix='.txt') as f:
        f.write(t); f.flush()
        return len(json.loads(subprocess.run([T,'-m',V,'-f',f.name,'--ids','--log-disable'],capture_output=True,text=True).stdout))
for p in ["a small village by a river","a modern city at night with twenty buildings","a pine forest with a lake","a snowy mountain with a cabin","a desert canyon"]:
    b=heuristic_blueprint(p); b=b[0] if isinstance(b,tuple) else b
    b=b if isinstance(b,EnvironmentBlueprint) else EnvironmentBlueprint.model_validate(b)
    pv=build_preview(b); pr={'preview':pv,'blueprint':b.model_dump(),'name':b.name}
    for msg in ["Add three benches near the lake"]:
        m=edit_messages(msg,compact_scene_summary(pr,msg,None))
        a,c=n(m[0]['content']),n(m[1]['content'])
        print(f"{p:45} objects {len(pv['objects']):4} rules {a} world {c} together {a+c} left of 8192: {8192-a-c}")
