/* =========================================================
   STORAGE
========================================================= */
const Storage = (() => {
  const KEY = 'grammarlock_save_v1';
  function defaultState(){
    return {
      tutorialDone:false,
      xp:0,
      hintsUsedTotal:0,
      levels:{} // id -> {completed:bool, stars:0-3, bestHints:number}
    };
  }
  function load(){
    try{
      const raw = localStorage.getItem(KEY);
      if(!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed);
    }catch(e){ return defaultState(); }
  }
  function save(state){
    try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){}
  }
  function reset(){ save(defaultState()); return defaultState(); }
  return { load, save, reset };
})();

/* =========================================================
   GRAMMAR  (S -> aSb | e ,  L = {a^n b^n | n>=1})
========================================================= */
const Grammar = (() => {
  function validate(str){
    if(typeof str !== 'string' || str.length === 0){
      return {valid:false, problem:'unequal', detail:'empty string has zero a\'s and zero b\'s'};
    }
    if(!/^[ab]+$/.test(str)){
      return {valid:false, problem:'symbol', detail:'contains a character other than a or b'};
    }
    if(!/^a+b+$/.test(str)){
      return {valid:false, problem:'order', detail:'symbols are not grouped as a block of a\'s followed by a block of b\'s'};
    }
    const na = (str.match(/a/g)||[]).length;
    const nb = (str.match(/b/g)||[]).length;
    if(na !== nb){
      return {valid:false, problem:'unequal', detail:`${na} a's vs ${nb} b's`};
    }
    return {valid:true, problem:null, detail:'equal a\'s and b\'s, all a\'s before all b\'s'};
  }

  function makeValid(n){ return 'a'.repeat(n)+'b'.repeat(n); }

  function makeUnequal(n, delta){
    // delta != 0, keep at least 1 of each where possible
    let bn = Math.max(1, n+delta);
    return 'a'.repeat(n)+'b'.repeat(bn);
  }

  function makeOrderBroken(n){
    // interleave a's and b's, same counts, but not grouped
    let s = 'a'.repeat(n)+'b'.repeat(n);
    // swap a middle 'a' and a middle 'b' to break the a*b* shape while keeping counts equal
    let arr = s.split('');
    let bIdx = arr.indexOf('b');
    if(bIdx > 0){
      let tmp = arr[bIdx-1];
      arr[bIdx-1] = arr[bIdx];
      arr[bIdx] = tmp;
    }
    return arr.join('');
  }

  function makeSymbolBroken(n){
    let s = 'a'.repeat(n)+'b'.repeat(n);
    let arr = s.split('');
    let mid = Math.floor(arr.length/2);
    arr[mid] = 'c';
    return arr.join('');
  }

  function makeMissingOne(n, which){
    return which==='a' ? 'a'.repeat(n) : 'b'.repeat(n);
  }

  function colorize(str){
    return str.split('').map(ch=>{
      if(ch==='a') return `<span class="sym-a">a</span>`;
      if(ch==='b') return `<span class="sym-b">b</span>`;
      return `<span class="sym-x">${ch}</span>`;
    }).join('');
  }

  return { validate, makeValid, makeUnequal, makeOrderBroken, makeSymbolBroken, makeMissingOne, colorize };
})();

/* =========================================================
   HINTS  (contextual, never reveal the answer directly)
========================================================= */
const Hints = (() => {
  const banks = {
    validate:[
      "Start by examining the relationship between the two symbols in the string.",
      "Count each type of symbol separately — how many a's, how many b's?",
      "Compare the two quantities, and check whether every a sits before every b."
    ],
    findProblem:[
      "Look closely at the order the symbols appear in, then at how many of each there are.",
      "Scan the string left to right — note exactly where one type of symbol ends and the other begins.",
      "Ask yourself: is the issue about quantity, about order, or about an unexpected character?"
    ],
    repair:[
      "Think about what a valid string of this language always has in equal amounts.",
      "A single symbol added or removed can sometimes rebalance the whole string.",
      "The fix should keep every a before every b, with matching counts on both sides."
    ],
    derivation:[
      "Remember the grammar only has two productions to choose from at each step.",
      "One production grows the string outward with a new a and a new b; the other ends the derivation.",
      "Check how many S's remain and how the surrounding a's and b's are nested around it."
    ],
    pattern:[
      "Look at how the length of each example changes as you move down the list.",
      "Track the count of a's compared to the count of b's in every example.",
      "Notice where the a's stop and the b's begin in each string."
    ]
  };
  function get(type, index){
    const bank = banks[type] || banks.validate;
    return bank[Math.min(index, bank.length-1)];
  }
  return { get };
})();

/* =========================================================
   LEVELS  — 25 levels across 5 tiers, procedurally built
========================================================= */
const TIERS = [
  {key:'easy', label:'EASY', emoji:'🟢', color:'#7fe0a7', range:[1,5]},
  {key:'normal', label:'NORMAL', emoji:'🔵', color:'#5eead4', range:[6,10]},
  {key:'hard', label:'HARD', emoji:'🟠', color:'#f0a94d', range:[11,15]},
  {key:'extreme', label:'EXTREME', emoji:'🔴', color:'#ef6a6a', range:[16,20]},
  {key:'hell', label:'HELL', emoji:'☠️', color:'#b98cf2', range:[21,25]}
];
function tierOf(levelId){
  return TIERS.find(t=>levelId>=t.range[0] && levelId<=t.range[1]);
}

// simple seeded RNG so a level's content is stable across a session but varied across levels
function seedRand(seed){
  let s = seed % 2147483647; if(s<=0) s+=2147483646;
  return function(){ s = s*16807 % 2147483647; return (s-1)/2147483646; };
}
function pick(rng, arr){ return arr[Math.floor(rng()*arr.length)]; }
function choice2(rng, options){ // shuffle array (fisher-yates) using rng
  const a = options.slice();
  for(let i=a.length-1;i>0;i--){ const j=Math.floor(rng()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
  return a;
}

const PROBLEM_LABELS = {
  unequal: "The number of a's and b's is different.",
  order: "The symbols are in the wrong order.",
  symbol: "The string contains an invalid symbol.",
  none: "The string is valid."
};

function buildValidateChallenge(rng, n, forceInvalidKind){
  const kinds = ['valid','unequal','order','symbol'];
  const kind = forceInvalidKind || pick(rng, kinds);
  let str;
  if(kind==='valid') str = Grammar.makeValid(n);
  else if(kind==='unequal') str = Grammar.makeUnequal(n, pick(rng,[1,-1,2]));
  else if(kind==='order') str = Grammar.makeOrderBroken(n);
  else str = Grammar.makeSymbolBroken(n);
  const res = Grammar.validate(str);
  return {
    type:'validate',
    kicker:'TYPE 1 · VALIDATION',
    prompt:'Does this string belong to the language?',
    display:str,
    options:[
      {id:'valid', label:'VALID'},
      {id:'invalid', label:'INVALID'}
    ],
    correctId: res.valid ? 'valid' : 'invalid'
  };
}

function buildFindProblemChallenge(rng, n){
  const kinds = ['unequal','order','symbol'];
  const kind = pick(rng, kinds);
  let str;
  if(kind==='unequal') str = Grammar.makeUnequal(n, pick(rng,[1,-1,2,-2]));
  else if(kind==='order') str = Grammar.makeOrderBroken(n);
  else str = Grammar.makeSymbolBroken(n);
  const res = Grammar.validate(str);
  const optIds = ['unequal','order','symbol','none'];
  const options = choice2(rng, optIds).map(id=>({id, label:PROBLEM_LABELS[id]}));
  return {
    type:'findProblem',
    kicker:'TYPE 2 · FIND THE PROBLEM',
    prompt:'What is wrong with this string?',
    display:str,
    options,
    correctId: res.problem
  };
}

function buildRepairChallenge(rng, n){
  // broken string: unequal counts by 1 (easiest to repair meaningfully)
  const kind = pick(rng, ['unequal','order']);
  let broken;
  if(kind==='unequal') broken = Grammar.makeUnequal(n, pick(rng,[1,-1]));
  else broken = Grammar.makeOrderBroken(n);
  const correct = Grammar.makeValid(n);
  const distractors = new Set();
  distractors.add(Grammar.makeUnequal(n, 1));
  distractors.add(Grammar.makeUnequal(n, -1));
  distractors.add(Grammar.makeOrderBroken(n));
  distractors.add(Grammar.makeValid(n+1));
  distractors.delete(correct);
  const distArr = Array.from(distractors).filter(s=>s!==correct).slice(0,3);
  while(distArr.length < 3){ distArr.push(Grammar.makeValid(n+distArr.length+2)); }
  const options = choice2(rng, [correct, ...distArr.slice(0,3)]).map(s=>({id:s, label:s}));
  return {
    type:'repair',
    kicker:'TYPE 3 · REPAIR',
    prompt:'Repair the string so that it belongs to the language. Choose the correctly repaired version.',
    display:broken,
    options,
    correctId: correct,
    monoOptions:true
  };
}

function buildDerivationChallenge(rng, n){
  // build derivation chain for a^n b^n : n applications of aSb then one epsilon
  const steps = ['S'];
  for(let i=1;i<=n;i++){
    steps.push('a'.repeat(i)+'S'+'b'.repeat(i));
  }
  steps.push('a'.repeat(n)+'b'.repeat(n)); // epsilon applied
  // choose a cut point k (index into steps, 0..steps.length-2), ask what's next
  const k = Math.floor(rng()*(steps.length-1)); // 0..len-2
  const shown = steps.slice(0,k+1);
  const correctNext = steps[k+1];
  // distractors
  const distractors = new Set();
  distractors.add('a'.repeat(k+2)+'b'.repeat(k+1)); // unbalanced growth
  distractors.add('a'.repeat(k)+'S'+'b'.repeat(k));  // no growth (repeat)
  distractors.add('a'.repeat(k+1)+'b'.repeat(k+1));  // premature termination
  distractors.delete(correctNext);
  const distArr = Array.from(distractors).slice(0,3);
  while(distArr.length<3){ distArr.push('a'.repeat(k+3)+'S'+'b'.repeat(k+1)); }
  const options = choice2(rng, [correctNext, ...distArr.slice(0,3)]).map(s=>({id:s, label:s || 'ε'}));
  return {
    type:'derivation',
    kicker:'TYPE 4 · DERIVATION',
    prompt:'Select the correct next step in this derivation.',
    displayChain: shown,
    options,
    correctId: correctNext,
    monoOptions:true
  };
}

function buildPatternChallenge(rng){
  const ns = [1,2,3,4];
  const examples = ns.map(n=>Grammar.makeValid(n));
  const correct = "Equal numbers of a's and b's, with every a positioned before every b.";
  const wrongs = [
    "Any number of a's and b's, in any order, as long as both appear.",
    "The symbols alternate strictly between a and b.",
    "Every string in the language has exactly the same total length."
  ];
  const options = choice2(rng, [correct, ...wrongs]).map(s=>({id:s, label:s}));
  return {
    type:'pattern',
    kicker:'TYPE 5 · GRAMMAR PATTERN',
    prompt:'What pattern do these strings follow?',
    displayList: examples,
    options,
    correctId: correct
  };
}

function buildChallengeForLevel(levelId){
  const rng = seedRand(levelId*7919+13);
  const tier = tierOf(levelId);
  let n, type;

  if(tier.key==='easy'){
    n = 2 + Math.floor(rng()*2); // 2-3
    type = pick(rng, ['validate','validate','findProblem']);
  } else if(tier.key==='normal'){
    n = 3 + Math.floor(rng()*3); // 3-5
    type = pick(rng, ['findProblem','validate','pattern']);
  } else if(tier.key==='hard'){
    n = 4 + Math.floor(rng()*3); // 4-6
    type = pick(rng, ['repair','findProblem','derivation']);
  } else if(tier.key==='extreme'){
    n = 3 + Math.floor(rng()*3); // 3-5 (derivation chains stay short)
    type = pick(rng, ['derivation','repair','findProblem']);
  } else { // hell
    n = 3 + Math.floor(rng()*4);
    type = pick(rng, ['validate','findProblem','repair','derivation','pattern']);
  }

  let challenge;
  if(type==='validate') challenge = buildValidateChallenge(rng, n);
  else if(type==='findProblem') challenge = buildFindProblemChallenge(rng, n);
  else if(type==='repair') challenge = buildRepairChallenge(rng, n);
  else if(type==='derivation') challenge = buildDerivationChallenge(rng, n);
  else challenge = buildPatternChallenge(rng);

  challenge.levelId = levelId;
  challenge.tier = tier;
  return challenge;
}

/* Level 25: multi-part master challenge */
function buildMasterChallenge(){
  const rng = seedRand(999);
  const n = 5;
  const broken = Grammar.makeUnequal(n, 1);
  const res = Grammar.validate(broken);
  const correct = Grammar.makeValid(n);
  const distArr = choice2(rng, [Grammar.makeUnequal(n,-1), Grammar.makeOrderBroken(n), Grammar.makeValid(n+1)]).slice(0,3);
  const options = choice2(rng, [correct, ...distArr]).map(s=>({id:s, label:s}));
  return {
    type:'repair',
    kicker:'☠️ MASTER GRAMMAR LOCK',
    prompt:`This specimen is invalid: it belongs to a family of near-misses of L = {aⁿbⁿ | n ≥ 1}. First identify its flaw is unequal symbol counts, then select the correctly repaired string.`,
    display:broken,
    options,
    correctId: correct,
    monoOptions:true,
    levelId:25,
    tier:tierOf(25),
    isMaster:true
  };
}

/* =========================================================
   GAME  (state + orchestration)
========================================================= */
const Game = (() => {
  let state = null;         // persisted save
  let current = null;       // current challenge object
  let hintsUsed = 0;
  let hintsShown = [];
  let answered = false;
  let activeLevelId = 1;

  function init(){ state = Storage.load(); }

  function unlockedLevels(){
    // level 1 always unlocked; level n unlocked if n-1 completed
    const set = new Set([1]);
    for(let i=1;i<=25;i++){
      if(state.levels[i] && state.levels[i].completed) set.add(i+1);
    }
    return set;
  }

  function isUnlocked(id){ return unlockedLevels().has(id); }
  function isCompleted(id){ return !!(state.levels[id] && state.levels[id].completed); }
  function starsFor(id){ return (state.levels[id] && state.levels[id].stars) || 0; }

  function totalStars(){
    let t=0; for(let i=1;i<=25;i++) t += starsFor(i); return t;
  }
  function completedCount(){
    let c=0; for(let i=1;i<=25;i++) if(isCompleted(i)) c++; return c;
  }

  function startLevel(id){
    activeLevelId = id;
    current = id===25 ? buildMasterChallenge() : buildChallengeForLevel(id);
    hintsUsed = 0;
    hintsShown = [];
    answered = false;
    return current;
  }

  function useHint(){
    if(hintsUsed >= 3 || answered) return null;
    const text = Hints.get(current.type, hintsUsed);
    hintsUsed++;
    hintsShown.push(text);
    return text;
  }

  function xpForHints(h){
    if(h===0) return 100;
    if(h===1) return 75;
    if(h===2) return 50;
    return 25;
  }

  function starsForHints(h, correct){
    if(!correct) return 0;
    if(h===0) return 3;
    if(h===1) return 2;
    return 1;
  }

  function submitAnswer(optionId){
    if(answered) return null;
    answered = true;
    const correct = optionId === current.correctId;
    const gained = correct ? xpForHints(hintsUsed) : 0;
    const stars = starsForHints(hintsUsed, correct);

    if(correct){
      state.xp += gained;
      state.hintsUsedTotal += hintsUsed;
      const prev = state.levels[activeLevelId] || {completed:false, stars:0, bestHints:99};
      const newStars = Math.max(prev.stars||0, stars);
      state.levels[activeLevelId] = {
        completed:true,
        stars:newStars,
        bestHints: Math.min(prev.bestHints===undefined?99:prev.bestHints, hintsUsed)
      };
      Storage.save(state);
    }
    return {correct, gained, stars, hintsUsed};
  }

  function markTutorialDone(){ state.tutorialDone = true; Storage.save(state); }
  function tutorialDone(){ return state.tutorialDone; }

  function resetAll(){ state = Storage.reset(); }

  return {
    init, unlockedLevels, isUnlocked, isCompleted, starsFor, totalStars, completedCount,
    startLevel, useHint, submitAnswer, markTutorialDone, tutorialDone, resetAll,
    getState:()=>state, getCurrent:()=>current, getActiveLevelId:()=>activeLevelId,
    getHintsUsed:()=>hintsUsed
  };
})();

/* =========================================================
   CFG PARSER  (generic — works for any user-built grammar)
========================================================= */
const CFG = (() => {
  const EPSILON_WORDS = new Set(['e','eps','epsilon','ε','']);

  function parseGrammarText(startSym, prodText){
    const start = (startSym||'').trim();
    if(!start) return {error:'Please provide a start symbol.'};
    if(!/^[A-Z][A-Z0-9\']?$/.test(start)) return {error:'Start symbol should be a single uppercase letter (e.g. S).'};

    const lines = prodText.split('\n').map(l=>l.trim()).filter(Boolean);
    if(lines.length===0) return {error:'Please enter at least one production rule.'};

    const productions = new Map(); // nonterminal -> array of rhs arrays (array of symbols)
    const nonterminals = new Set([start]);

    for(const line of lines){
      const arrowMatch = line.split(/->|→/);
      if(arrowMatch.length < 2) return {error:`Could not parse line: "${line}" — expected a rule like S -> aSb`};
      const lhs = arrowMatch[0].trim();
      if(!/^[A-Z][A-Z0-9\']?$/.test(lhs)) return {error:`Left side "${lhs}" must be a single uppercase non‑terminal.`};
      nonterminals.add(lhs);
      const rhsFull = arrowMatch.slice(1).join('->');
      const alts = rhsFull.split('|').map(a=>a.trim());
      for(const alt of alts){
        if(EPSILON_WORDS.has(alt.toLowerCase())){
          if(!productions.has(lhs)) productions.set(lhs, []);
          productions.get(lhs).push([]);
        } else {
          // tokenize: consecutive uppercase = separate nonterminal chars, others = terminal chars
          const symbols = alt.replace(/\s+/g,'').split('');
          if(!productions.has(lhs)) productions.set(lhs, []);
          productions.get(lhs).push(symbols);
        }
      }
    }

    // second pass: register any uppercase symbol appearing in RHS as a nonterminal
    for(const rhsList of productions.values()){
      for(const rhs of rhsList){
        for(const sym of rhs){
          if(/^[A-Z]$/.test(sym)) nonterminals.add(sym);
        }
      }
    }

    if(!productions.has(start)) return {error:`No production defined for the start symbol "${start}".`};

    const terminals = new Set();
    for(const rhsList of productions.values()){
      for(const rhs of rhsList){
        for(const sym of rhs){
          if(!nonterminals.has(sym)) terminals.add(sym);
        }
      }
    }

    return {grammar:{start, nonterminals, terminals, productions}};
  }

  function makeParser(grammar){
    let callCount = 0;
    const MAX_CALLS = 150000;
    const MAX_DEPTH = 60;

    function parseSeq(symbols, str, pos, depth){
      if(depth>MAX_DEPTH || callCount>MAX_CALLS) return [];
      if(symbols.length===0) return [{endPos:pos, trees:[]}];
      const [first, ...rest] = symbols;
      const firstResults = parseSymbol(first, str, pos, depth+1);
      const out = [];
      for(const r of firstResults){
        const restResults = parseSeq(rest, str, r.endPos, depth+1);
        for(const rr of restResults){
          out.push({endPos: rr.endPos, trees:[r.tree, ...rr.trees]});
          if(out.length>40) return out; // cap branching
        }
      }
      return out;
    }

    function parseSymbol(sym, str, pos, depth){
      callCount++;
      if(callCount>MAX_CALLS || depth>MAX_DEPTH) return [];
      if(!grammar.nonterminals.has(sym)){
        if(str[pos]===sym) return [{endPos:pos+1, tree:{sym, terminal:true}}];
        return [];
      }
      const prods = grammar.productions.get(sym) || [];
      const results = [];
      for(const rhs of prods){
        if(rhs.length===0){
          results.push({endPos:pos, tree:{sym, children:[{sym:'ε', terminal:true}]}});
          continue;
        }
        const seqResults = parseSeq(rhs, str, pos, depth+1);
        for(const sr of seqResults){
          results.push({endPos: sr.endPos, tree:{sym, children: sr.trees}});
        }
      }
      return results;
    }

    return {
      parse(str){
        callCount = 0;
        const results = parseSymbol(grammar.start, str, 0, 0);
        const full = results.find(r => r.endPos === str.length);
        return full ? full.tree : null;
      }
    };
  }

  function treeToHtml(node){
    if(node.terminal){
      return `<li><span class="tnode leaf">${node.sym}</span></li>`;
    }
    const kids = node.children.map(treeToHtml).join('');
    return `<li><span class="tnode">${node.sym}</span><ul>${kids}</ul></li>`;
  }

  function renderTree(tree){
    return `<ul class="ptree">${treeToHtml(tree)}</ul>`;
  }

  return { parseGrammarText, makeParser, renderTree };
})();

/* =========================================================
   APP  (screens + rendering)
========================================================= */
const App = (() => {
  const screens = ['home','tutorial','levels','game','result','master','guide','activity'];
  let builtGrammar = null;
  let lastCheckedValidStrings = [];
  let cameFromHome = true;

  function show(id){
    screens.forEach(s=>{
      document.getElementById('screen-'+s).classList.toggle('hidden', s!==id);
    });
    window.scrollTo({top:0, behavior:'smooth'});
    refreshTopbar();
  }

  function refreshTopbar(){
    document.getElementById('topXp').textContent = Game.getState().xp + ' XP';
  }

  function goHome(){ show('home'); }

  function startGamePressed(){
    if(Game.tutorialDone()){
      goLevelSelect();
    } else {
      cameFromHome = true;
      goTutorial(false);
    }
  }

  const TUTORIAL_STEPS = [
    {title:'Read the grammar.', body:'Every lock displays a rule from G = ({S},{a,b},P,S): S → aSb | ε. Know it before you touch the door.'},
    {title:'Examine the string.', body:'Each challenge shows a string made of a\'s and b\'s. Study its symbols, their order, and their counts.'},
    {title:'Determine whether it follows the grammar.', body:'A valid string has equal a\'s and b\'s, with every a positioned before every b, and at least one of each.'},
    {title:'Answer the challenge.', body:'Challenges take different forms: validation, finding the problem, repairing a string, derivations, and pattern recognition.'},
    {title:'Correct answers unlock the door.', body:'Get it right and the lock springs open — the door animates, and you bank XP.'},
    {title:'Hints can help when stuck.', body:'Up to 3 hints per lock. Hints guide your reasoning — they never hand you the answer.'},
    {title:'Score is based on correctness, NOT speed.', body:'There is no timer that affects your score. Take the time you need — think it through.'}
  ];

  function goTutorial(fromMenu){
    cameFromHome = !fromMenu ? true : cameFromHome;
    show('tutorial');
    const wrap = document.getElementById('tutSteps');
    wrap.innerHTML = TUTORIAL_STEPS.map((s,i)=>`
      <div class="tut-step ${i===0?'active':''}">
        <div class="tut-num">${i+1}</div>
        <div class="tut-body"><h3>${s.title}</h3><p>${s.body}</p></div>
      </div>
    `).join('');
    document.getElementById('tutEnterBtn').textContent = Game.tutorialDone() ? 'CONTINUE →' : 'ENTER TRAINING →';
  }

  function finishTutorial(){
    Game.markTutorialDone();
    goLevelSelect();
  }

  function goGuide(){ show('guide'); }
  function goBackFromGuide(){ Game.tutorialDone() ? goLevelSelect() : goHome(); }

  function goLevelSelect(){
    show('levels');
    renderLevelSelect();
  }

  function renderLevelSelect(){
    const container = document.getElementById('tierContainer');
    const unlocked = Game.unlockedLevels();
    container.innerHTML = TIERS.map(tier=>{
      const tiles = [];
      for(let id=tier.range[0]; id<=tier.range[1]; id++){
        const locked = !unlocked.has(id);
        const done = Game.isCompleted(id);
        const stars = Game.starsFor(id);
        const starStr = done ? '★'.repeat(stars)+'☆'.repeat(3-stars) : '';
        tiles.push(`
          <div class="level-tile ${locked?'locked':''} ${done?'done':''}" style="${locked?'':'border-color:'+tier.color+'33'}"
               onclick="${locked?'':'App.enterLevel('+id+')'}">
            <div class="num">${locked ? '🔒' : (done ? '✓' : id)}</div>
            ${!locked ? `<div class="stars">${starStr || '&nbsp;'}</div>` : ''}
          </div>
        `);
      }
      return `
        <div class="tier-block">
          <div class="tier-head"><span class="dot" style="background:${tier.color}"></span><h2 style="color:${tier.color}">${tier.emoji} ${tier.label} — Levels ${tier.range[0]}–${tier.range[1]}</h2></div>
          <div class="level-grid">${tiles.join('')}</div>
        </div>
      `;
    }).join('');
  }

  function enterLevel(id){
    show('game');
    const challenge = Game.startLevel(id);
    renderGameHeader(challenge);
    renderChallenge(challenge);
  }

  function renderGameHeader(challenge){
    document.getElementById('gameLevelLabel').textContent = 'LEVEL ' + challenge.levelId;
    document.getElementById('gameDiffTag').textContent = challenge.tier.emoji + ' ' + challenge.tier.label;
    document.getElementById('gameDiffTag').style.color = challenge.tier.color;
    document.getElementById('gameDiffTag').style.borderColor = challenge.tier.color+'55';
    document.getElementById('levelProgressFill').style.width = ((challenge.levelId-1)/25*100)+'%';
    document.getElementById('gameXpLabel').textContent = Game.getState().xp + ' XP';
    document.getElementById('doorLockIcon').textContent = '🔒';
    document.getElementById('doorLockRing').setAttribute('stroke', '#f0a94d');
  }

  function renderChallenge(ch){
    const card = document.getElementById('challengeCard');
    let bodyHtml = '';

    if(ch.type==='validate' || ch.type==='findProblem'){
      bodyHtml = `<div class="string-display mono">${Grammar.colorize(ch.display)}</div>`;
    } else if(ch.type==='repair'){
      bodyHtml = `<div class="string-display mono">${Grammar.colorize(ch.display)}</div>`;
    } else if(ch.type==='derivation'){
      bodyHtml = `<div class="deriv-chain">${
        ch.displayChain.map((line,i)=>{
          const arrow = i>0 ? `<div class="arrow">↓</div>` : '';
          return arrow + `<div>${line==='' ? 'ε' : line}</div>`;
        }).join('')
      }<div class="arrow">↓ ?</div></div>`;
    } else if(ch.type==='pattern'){
      bodyHtml = `<div class="pattern-list">${ch.displayList.map(s=>`<span class="chip mono">${s}</span>`).join('')}</div>`;
    }

    const optionsHtml = ch.options.map((opt,i)=>`
      <button class="opt-btn ${ch.monoOptions?'mono':''}" data-optid="${encodeURIComponent(opt.id)}" onclick="App.selectOption(this)">
        <span class="k">${String.fromCharCode(65+i)}</span> ${opt.label===''?'ε':opt.label}
      </button>
    `).join('');

    card.innerHTML = `
      <div class="challenge-kicker">${ch.kicker}</div>
      <p class="challenge-q">${ch.prompt}</p>
      ${bodyHtml}
      <div class="options-grid" id="optionsGrid">${optionsHtml}</div>
      <div id="hintArea"></div>
      <div class="hint-row">
        <button class="btn btn-ghost" id="hintBtn" onclick="App.requestHint()">💡 HINT (<span id="hintsLeft">3</span> left)</button>
      </div>
      <div id="feedbackArea"></div>
    `;
  }

  function requestHint(){
    const text = Game.useHint();
    if(text===null) return;
    const area = document.getElementById('hintArea');
    const div = document.createElement('div');
    div.className = 'hint-box unlock-flash';
    div.innerHTML = `🧠 <span><b>SYSTEM HINT:</b> ${text}</span>`;
    area.appendChild(div);
    const left = 3 - Game.getHintsUsed();
    document.getElementById('hintsLeft').textContent = left;
    if(left<=0) document.getElementById('hintBtn').disabled = true;
  }

  function selectOption(btnEl){
    const ch = Game.getCurrent();
    const optId = decodeURIComponent(btnEl.getAttribute('data-optid'));
    const result = Game.submitAnswer(optId);
    if(!result) return;

    // disable all options, mark correct/wrong
    document.querySelectorAll('#optionsGrid .opt-btn').forEach(b=>{
      b.disabled = true;
      const bid = decodeURIComponent(b.getAttribute('data-optid'));
      if(bid === ch.correctId) b.classList.add('correct');
      else if(b===btnEl) b.classList.add('wrong');
    });
    document.getElementById('hintBtn').disabled = true;

    const feedback = document.getElementById('feedbackArea');
    if(result.correct){
      feedback.innerHTML = `
        <div class="feedback-banner ok unlock-flash">
          <span class="msg">✅ CORRECT — DOOR UNLOCKED</span>
          <span class="xp-tag">+${result.gained} XP</span>
        </div>`;
      document.getElementById('doorLockIcon').textContent = '🔓';
      document.getElementById('doorLockRing').setAttribute('stroke', '#7fe0a7');
      document.getElementById('gameXpLabel').textContent = Game.getState().xp + ' XP';
      document.getElementById('topXp').textContent = Game.getState().xp + ' XP';
      setTimeout(()=>{ goResult(ch, result); }, 950);
    } else {
      feedback.innerHTML = `
        <div class="feedback-banner bad unlock-flash">
          <span class="msg">❌ NOT QUITE — the door stays locked.</span>
          <button class="btn btn-amber" onclick="App.enterLevel(${ch.levelId})">TRY AGAIN</button>
        </div>`;
    }
  }

  function goResult(ch, result){
    if(ch.isMaster){
      goMaster();
      return;
    }
    show('result');
    document.getElementById('resultStars').textContent = '★'.repeat(result.stars) + '☆'.repeat(3-result.stars);
    document.getElementById('resultXp').textContent = '+' + result.gained + ' XP';
    const nextBtn = document.getElementById('nextLevelBtn');
    if(ch.levelId >= 25){
      nextBtn.textContent = 'FINISH →';
    } else {
      nextBtn.textContent = 'NEXT LEVEL →';
    }
  }

  function nextLevel(){
    const cur = Game.getActiveLevelId();
    if(cur >= 25){
      goMaster();
    } else {
      enterLevel(cur+1);
    }
  }

  function goMaster(){
    show('master');
    const st = Game.getState();
    document.getElementById('mTotalXp').textContent = st.xp;
    document.getElementById('mLevels').textContent = Game.completedCount() + '/25';
    document.getElementById('mStars').textContent = Game.totalStars() + '/75';
    document.getElementById('mHints').textContent = st.hintsUsedTotal;
  }

  function playAgain(){
    Game.resetAll();
    goHome();
  }

  /* ---------- BUILD & TEST ACTIVITY ---------- */
  function goActivity(){ show('activity'); }

  function buildGrammar(){
    const start = document.getElementById('startSymbolInput').value;
    const prodText = document.getElementById('prodInput').value;
    const summaryEl = document.getElementById('grammarSummary');
    const res = CFG.parseGrammarText(start, prodText);
    if(res.error){
      builtGrammar = null;
      summaryEl.innerHTML = `<div class="grammar-err">⚠ ${res.error}</div>`;
      return;
    }
    builtGrammar = res.grammar;
    const g = res.grammar;
    const N = Array.from(g.nonterminals).join(', ');
    const T = Array.from(g.terminals).join(', ');
    const P = Array.from(g.productions.entries()).map(([lhs, rhsList])=>{
      const rhsStrs = rhsList.map(r=> r.length===0 ? 'ε' : r.join(''));
      return `${lhs} → ${rhsStrs.join(' | ')}`;
    }).join('<br>');
    summaryEl.innerHTML = `
      <div class="grammar-readout mono">
        <span class="k">N</span> = { ${N} }<br>
        <span class="k">T</span> = { ${T} }<br>
        <span class="k">S</span> = ${g.start}<br>
        <span class="k">P</span>:<br>${P}
      </div>`;
  }

  function checkStrings(){
    const resultsEl = document.getElementById('stringResults');
    if(!builtGrammar){
      resultsEl.innerHTML = `<div class="grammar-err">⚠ Build a grammar first (step 1).</div>`;
      return;
    }
    const raw = document.getElementById('stringsInput').value;
    const strs = raw.split(/[\n,]/).map(s=>s.trim()).filter(s=>s.length>0);
    if(strs.length===0){
      resultsEl.innerHTML = `<div class="grammar-err">⚠ Enter at least one string to test.</div>`;
      return;
    }
    lastCheckedValidStrings = [];
    const parser = CFG.makeParser(builtGrammar);
    resultsEl.innerHTML = strs.map(s=>{
      const tree = parser.parse(s);
      const ok = !!tree;
      if(ok) lastCheckedValidStrings.push(s);
      return `<span class="ex-chip ${ok?'good':'bad'} mono">${s || 'ε'} — ${ok?'VALID':'INVALID'}</span>`;
    }).join('');
    if(lastCheckedValidStrings.length>0){
      document.getElementById('treeStringInput').value = lastCheckedValidStrings[0];
    }
  }

  function generateTree(){
    const treeArea = document.getElementById('treeArea');
    if(!builtGrammar){
      treeArea.innerHTML = `<div class="grammar-err">⚠ Build a grammar first (step 1).</div>`;
      return;
    }
    const str = document.getElementById('treeStringInput').value.trim();
    if(!str){
      treeArea.innerHTML = `<div class="grammar-err">⚠ Enter a string to generate its parse tree.</div>`;
      return;
    }
    const parser = CFG.makeParser(builtGrammar);
    const tree = parser.parse(str);
    if(!tree){
      treeArea.innerHTML = `<div class="grammar-err">❌ "${str}" is not valid under this grammar — no parse tree exists.</div>`;
      return;
    }
    treeArea.innerHTML = `<div class="feedback-banner ok" style="margin-bottom:10px;"><span class="msg">✅ "${str}" is valid — parse tree below</span></div>${CFG.renderTree(tree)}`;
  }

  return {
    goHome, startGamePressed, goTutorial, finishTutorial, goGuide, goBackFromGuide,
    goLevelSelect, enterLevel, requestHint, selectOption, nextLevel, playAgain,
    goActivity, buildGrammar, checkStrings, generateTree
  };
})();

Game.init();
App.goHome();