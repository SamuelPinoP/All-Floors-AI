"""What people ask of a spell that none can do yet, and the words that ask for nothing (#436).

`spell_chat.py` reads sentences with these, so that whatever is left out is named in the answer.
"""

from __future__ import annotations

import re
from typing import NamedTuple


class Wish(NamedTuple):
    """Something people ask of a spell that none can do yet."""

    said: re.Pattern[str]
    # What to call it after "a spell can't", and the nearest thing that works.
    what: str
    nearest: str
    # Elements that do it already.
    does: tuple[str, ...] = ()


# What a spell that fills a space can be anyway.
FILLS_IT = ("build something that stays", "take that shape")
_SPACES = ("A wall, a ring, a dome, a cone or a path can be of dark glass, ice, fire, lightning or mist: say "
           "\"a wall of ice\".")
_BLINDS = "A field of dark glass is the nearest: enemies inside it can't see you."
_THEM = r"(?:him|her|it|them|(?:the |an |all |every |each |any )?(?:enem(?:y|ies)|targets?|golems?|foes?|monsters?))"
WISHES = [Wish(re.compile(rf"\b(?:{said})(?![\w'])", re.I), *rest) for said, *rest in (
    (rf"(?:make|let|have|turn|set)s?\s+{_THEM}\s+(?:\w+\s+)?(?:fight|attack|hit|kill|against)\w*\s+(?:each other"
     rf"|one another"
     r"|themselves|their (?:friends|allies)|(?:the )?other enemies)|turns?\s+(?:enemies"
     r"|them) (?:against each other|into"
     r" (?:allies|friends))|(?:mind[\s-]?control|charm|hypnoti[sz]e|brainwash)\w*(?:\s+" + _THEM + ")?",
     "turn enemies against each other", _BLINDS),
    (r"(?:cure|revive|regenerat|restor)\w*(?:\s+(?:me|my|you|us|the|player|allies|friends|people"
     r"|health|life|hp|some))*"
     r"|(?:drain|leech|steal|absorb)\w*(?:\s+(?:their|its|his|the|enem\w+|health|life|hp))*|life\s?steal",
     "do that with health", "It can heal you: say \"that heals me 20\"."),
    (r"(?:armou?r|guard)\w*(?:\s+(?:me|you|us|the|player|allies|my|friends))*|invincib\w*|invulnerab\w*",
     "make anybody invincible", "It can shield you: say \"that shields me against 50\"."),
    (rf"(?:push|pull|knock|blow|fling|toss|drag|lift|suck)\w*\s+(?:{_THEM}\s*)?(?:back(?:wards)?|away|up"
     rf"|towards? \w+|in(?:to)?"
     rf" the \w+|down|over|closer|together)|knock\s?back|(?:push|pull|fling|drag|lift)\w*\s+{_THEM}",
     "move enemies like that", "It can push them or pull them: say \"that pulls enemies closer\"."),
    (r"(?:bounc|ricochet|chain)\w*(?:\s+(?:to|between|from|off|the|nearby|other|enem\w+|walls?|one|next|another))*"
     rf"|(?:jump|leap|spread|arc)\w*\s+(?:from\s+(?:one \w+|{_THEM})\s+to\s+"
     rf"(?:(?:the )?(?:next|others?)|another|{_THEM})(?:\s+(?:one|enemy|target))?|between\s+\w+|to (?:other"
     rf"|nearby|the next)\s*"
     r"\w*)", "jump from one enemy to the next",
     "Say \"where I look\" to aim it at a spot, and make as many as 60 come down."),
    (r"(?:explod|explosi|detonat|erupt)\w*(?:\s+(?:on|when|and|in|into|after|with|a|an|the|big|huge|impact"
     r"|landing|contact"
     r"|it|they|hits?|touch\w*))*|(?:splash|area)(?:[\s-]of[\s-]effect)?\s*damage|aoe|blast radius|shockwaves?",
     "blow up where it lands", "Every piece hurts what it hits, so more of them cover more ground."),
    (rf"(?:teleport|blink|dash|levitat)\w*(?:\s+(?:me|you|{_THEM}|to|away|forward|behind|there))*"
     r"|(?:makes?|lets?|turns?)\s+(?:me|you|the player|us)\s+(?:fly|faster|invisible|run|float|bigger"
     r"|stronger|giant)\w*"
     r"|invisib\w*", "change you or an enemy like that",
     "It can heal you, shield you, or take you where you look: say \"that teleports me where I look\"."),
    (r"(?:summon|call|spawn|rais|conjur)\w*\s+(?:up\s+)?(?:(?!ice|fire|lightning"
     r"|ghost)[\w'-]+\s+){0,3}?(?:wol(?:f|ves)|skeletons?"
     r"|zombies?|minions?|creatures?|animals?|dragons?|spirits?|army|armies|soldiers?|undead|demons?|pets?|bears?"
     r"|birds?|bats?"
     r"|spiders?|snakes?|clones?|allies|helpers?|elementals?)|(?:wol(?:f|ves)|skeletons?|zombies?|minions?"
     r"|dragons?|demons?"
     r"|clones?)", "call those",
     "It can call any animal or monster that I have a body for: say \"that calls a wolf to my side\"."),
    (rf"(?:stun|paraly[sz]|immobili[sz]|petrif|root)\w*(?:\s+{_THEM})?|(?:hold|stop"
     rf"|trap)s?\s+{_THEM}(?:\s+(?:still|in place"
     r"|from moving))?", "hold an enemy like that", "It can hold one still: say \"that stuns enemies for 3 seconds\".",
     ("ice", "lightning")),
    (r"mana|(?:cost|use|need|drain)s?\s+(?:mana|energy|stamina)|charg(?:e|es|ed|ing)(?:\s+up)?"
     r"(?!\s+(?:at|into|through|over|towards?)\b)|level(?:s|ed"
     r"|ing)?\s*up"
     r"|upgrad\w*|combos?|xp|skill points?", "be charged, paid for or levelled up",
     "The wait between two casts is what holds it back, such as \"every 10 seconds\"."),
    (r"(?:in\s+)?(?:purple|pink|green|violet|golden|gold|rainbow|silver|turquoise|teal|crimson|multi[\s-]?colou?red"
     r"|colou?r(?:s|ed|ful)?)", "take another color with dark glass",
     "Ice, fire, lightning, rocks, mist and a ghost ship can take any color.",
     ("ice", "fire", "lightning", "stone", "mist", "ghost")),
    (r"walls?|bridges?|platforms?|domes?|cages?|pillars?|barriers?", "build something that stays",
     _SPACES, ("dark", "mist")),
    (r"beams?|lasers?|rays?|spirals?|circl(?:e|es|ing)(?:\s+(?:around|of)\s+\w+)?"
     r"|orbit\w*(?:\s+(?:around\s+)?\w+)?|waves?|cones?"
     r"|rings?|vortex|whirlpools?|tornado(?:es|s)?", "take that shape",
     _SPACES, ("mist",)),
    (r"automatic\w*|by itself|on its own|passive\w*|only at (?:night|day)|when(?:ever)?\s+(?:an?\s+"
     r"|the\s+)?enem\w+\s+(?:is|are|comes?"
     r"|gets?|attacks?)(?:\s+(?:near\w*|close|me))?", "start by itself", "It starts when you press its key."),
)]
NAMED = {"ice": "ice", "fire": "fire", "lightning": "lightning", "dark": "dark glass", "mist": "mist",
         "ghost": "a ghost ship", "stone": "stone", "thing": "a model", "water": "water",
         "wind": "wind", "poison": "poison",
         "arcane": "arcane", "light": "light"}
# Words that also say how something else looks or where it is, so alone they don't ask for a second element.
ALSO = re.compile(r"\b(?:light|air|sun|earth|cold|dark(?!\s+(?:magic|glass|energy))\w*|shadow\w*|water|storm"
             r"|shock|burn\w*|freez\w*"
                   r"|frozen|rocks?|boulders?|sparks?|snow|mist\w*|fog\w*|haz[ey]|smoke)\b", re.I)
# What each kind of spell does by itself, so nobody has to be told that it can't.
DOES = {
    "ice": r"freez\w*|frozen|cold|chill\w*|slow\w*|sharp|pierc\w*|stab\w*|impal\w*",
    "fire": r"burn\w*|hot|heat|melt\w*|ignit\w*|flam\w*|smok\w*|glow\w*|red|orange",
    "lightning": r"shock\w*|stun\w*|zap\w*|electr\w*|thunder\w*|storm\w*|bright|glow\w*",
    "stone": r"push\w*|knock\w*|stagger\w*|stumbl\w*|heav\w*|ground|dirt|dust\w*|soil|break\w*|broken|shatter\w*"
                r"|crumbl\w*|crush\w*|smash\w*|tear\w*|torn|rip\w*|pull\w*|lift\w*|ris(?:e|es|ing)|hang\w*|hover\w*"
                r"|float\w*|huge|large|giant|pieces?|rubble|mountains?|gr[ae]y|black",
    "dark": r"blind\w*|see|sees|seeing|vision|sight|light|allies|ally|friends?|people|normal\w*|eyes?|darken\w*"
                r"|intensity|percent"
            r"|line|corridor|tunnel|zones?|areas?|fields?|spaces?|walls?|barriers?|veils?|glass|obsidian|inside"
            r"|within|cover\w*|length"
            r"|width|height|forward|last\w*|stay\w*|remain\w*|unable|able|same|lets?|get|gets|through|cannot"
            r"|can't|doesn't|won't"
            r"|black\w*|dim|rise\w*|rais\w*|open\w*|fill\w*|creates?|completely|totally|fully|enter\w*",
    "ghost": r"ships?|boats?|galleons?|vessels?|sail\w*|ghost\w*|phantom|spectral|haunted|mist\w*|fog\w*|pale"
                r"|ram\w*|run\w*|crash\w*"
             r"|smash\w*|charg\w*|goes|through|glow\w*|colou?r\w*|red|crimson|orange|yellow|gold(?:en)?|green|turquoise|teal"
             r"|blue|purple|violet|pink|white|silver|gr[ae]y|black|swift\w*|speedy|knots?|mph|kmh|kph|hour|pirate\w*|old|height|size|sea|sinks?|disappear\w*|vanish\w*|rise\w*",
}
DOES["mist"] = (DOES["dark"] + r"|hid(?:e|es|den|ing)|thick|thin|dense|heavy|light|soft|roll\w*|drift\w*|gather\w*"
                r"|hang\w*")
# What is said of any space that is filled, whatever it's filled with.
DOES_A_SPACE = (
    r"around|inside|within|cover\w*|surround\w*|enclos\w*|encircl\w*|trap\w*|cag\w*|lock\w*|block\w*|protect\w*|keep\w*"
    r"|out|away|through|last\w*|stay\w*|remain\w*|length|width|height|diameter|radius|thick\w*|wide|across|rais\w*"
    r"|ris\w*|grow\w*|open\w*|fill\w*|creat\w*|stand\w*|form\w*|whole|ground|floor|walk\w*|step\w*|run\w*|leav\w*"
    r"|breath\w*|enter\w*|anyone|anybody|zones?|areas?|fields?|rings?|domes?|walls?|cones?|paths?|lines?|circles?|glass")
DOES["thing"] = (
    r"crush\w*|smash\w*|flatten\w*|squash\w*|drop\w*|plummet\w*|plung\w*|crash\w*|charg\w*|driv\w*|run\w*|rush\w*"
    r"|rac\w*|roll\w*|ram\w*|slid\w*|ris\w*|rais\w*|burst\w*|emerg\w*|erupt\w*|sprout\w*|grow\w*|tumbl\w*|spin\w*"
    r"|swing\w*|slam\w*|heav\w*|weigh\w*|hurl\w*|hurtl\w*|toss\w*|fling\w*|lob\w*|div\w*|swoop\w*|bur(?:y|ies)|sail\w*"
    r"|gallop\w*|earth|heavens?|through|solid|burn\w*|ghost\w*|ice|icy|fire|fiery|stone|breaks?|breaking|stab\w*|slic\w*"
    r"|lift\w*|circle|straight|hard\w*|pierc\w*|jump\w*|leap\w*|knock\w*|push\w*")
TALK = re.compile(
    r"\b(?:kills?|killing|every(?:one|body)|who\w*|whatever|i\'(?:m|ve|ll|d)|costs?|builds?|strong\w*|weak\w*|fast\w*|slower|doing|done|moments?|instant\w*|letters?|move\w*"
    r"|destroy\w*|defeat\w*|hurt\w*|wound\w*|harm\w*|dies?|dead|fight\w*|battle|combat|deal\w*|deals|tak\w*"
    r"|caus\w*|giv\w*"
    r"|go|goes|going|come|comes|coming|get|gets|start\w*|happen\w*|work\w*|try|know|think|see|show\w*|thanks?"
    r"|thank|hello|hi|dear|guys?|bro|sir"
    r"|sure|maybe|perhaps|also|too|again|about|like|kind|sort|stuff|thing|things|something|anything|idea|okay|yes"
    r"|lot|lots|bit|few|many|several"
    r"|daughter|son|friend|kids?|boy|girl|brother|sister|because|since|until|after|before|during|once|same|own"
    r"|real|realistic|actually|basically"
    r"|between|toward|towards|across|along|around|behind|beside|below|nearby|nearest|closest|close|near|next"
    r"|direct\w*|exactly|about|roughly"
    r"|home|homing|follow\w*|track\w*|seek\w*|chas\w*|left|right|middle|center|centre|top|sharp|shiny|sparkl\w*"
    r"|clear|crystal\w*|blue|white|made|make"
    r"|consist\w*|contain\w*|form\w*|shap\w*|size|sized|speed|speeds|land|lands|landing|touch\w*|impact\w*|sent"
    r"|send|sends|sending|rapid\w*"
    r"|person|someone|somebody|anybody|anyone|body|bodies|head|heads|chest|face|be|been|being|let|lets|name|title"
    r"|here|how|why|minus|plus|per"
    r"|percent|half|full|hard\w*|keyboard|click|time|version|way|ways|bad|evil|enemy's|level|amount|number|keep\w*|both"
    r"|either|lose\w*|loses"
    r"|away|down|up|back|bottom|high|low|long|short|wide|narrow|thick|thin|thousand|hundred|dozen|couple|pair"
    r"|barrage|volley|salvo|swarm"
    r"|storm|shower|rain\w*|hail\w*|fall\w*|drop\w*|thrown?|throwing|shoot\w*|shot|cast|casted|launched)\b", re.I)

# What can be set about each kind, for the answer to words that nothing here knows.
SETS = {
    "dark": "I can set its shape and size, how dark it is, how long it stays, the key and the wait between two casts.",
    "ghost": "I can set how tall and fast it is, its color, how bright and loud it is, how hard it hits, how far it "
             "sails, the key and the wait between two casts.",
}
SETS["mist"] = ("I can set its shape and size, how thick it is, how long it stays, the key and the wait between two "
                "casts.")
SETS_SPACE = ("I can set its shape and size, where it stands, how long it stays, what it takes each second, the key "
              "and the wait between two casts.")
SETS["thing"] = ("I can set which model it is, its size, how it comes, what it's made of, how many there are, how hard "
                 "they hit, their speed and sound, the key and the wait between two casts.")
SETS_USUAL = ("I can set how many there are, how hard they hit, how far they go, the key, the wait between two casts, "
              "and their color, brightness, size, speed, trail, light and sound.")
