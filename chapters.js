// The 10 chapters of the Story Bible. Generated from ui-prototypes/src/S.js, then edited by hand.
// key: stable id saved in drafts and in the card (extensions.cardsmith); never rename one.
export const CHAPTERS = [
  {
    id: "spark",
    name: "Spark",
    cn: "灵感",
    sub: "The story in one sentence",
    out: "the brief and creator notes",
    questions: [
      {
        key: "spark.idea",
        label: "The idea",
        cn: "一句话想法",
        hint: "who, where, what goes wrong"
      },
      {
        key: "spark.tone",
        label: "Tone and genre",
        cn: "基调与类型",
        hint: "how it should feel to read"
      },
      {
        key: "spark.fun",
        label: "The fun on repeat",
        cn: "反复好玩的事",
        hint: "what the player gets to do again and again"
      },
      {
        key: "spark.builtin_contrast",
        label: "Built-in contrast",
        cn: "自带的反差",
        hint: "the irony inside the idea",
        advanced: true
      }
    ]
  },
  {
    id: "contract",
    name: "Contract",
    cn: "约定",
    sub: "How this story is played",
    out: "the format of every reply",
    questions: [
      {
        key: "contract.player",
        label: "Who the player is",
        cn: "玩家是谁",
        hint: "a role, not a personality"
      },
      {
        key: "contract.narration",
        label: "Narration",
        cn: "叙述格式",
        hint: "person, tense, reply length"
      },
      {
        key: "contract.inner_thoughts",
        label: "Inner thoughts",
        cn: "内心想法",
        hint: "how much of his head we see"
      },
      {
        key: "contract.content_limits",
        label: "Content limits",
        cn: "内容边界",
        hint: "what never appears, what fades to black",
        advanced: true
      }
    ]
  },
  {
    id: "world",
    name: "World",
    cn: "世界",
    sub: "What is different from our world",
    out: "lorebook entries",
    questions: [
      {
        key: "world.core_rules",
        label: "Core rules",
        cn: "核心规则",
        hint: "3 to 5 things unlike our world"
      },
      {
        key: "world.limits_costs",
        label: "Limits and costs",
        cn: "限制与代价",
        hint: "what the special thing cannot do, and its price"
      },
      {
        key: "world.places",
        label: "Where it opens",
        cn: "地点",
        hint: "where scenes happen"
      },
      {
        key: "world.powers_taboos",
        label: "Powers and taboos",
        cn: "势力与禁忌",
        hint: "who is in charge, what is forbidden",
        advanced: true
      }
    ]
  },
  {
    id: "moment",
    name: "Moment",
    cn: "此刻",
    sub: "The instant the story opens",
    out: "scenario",
    questions: [
      {
        key: "moment.opening_moment",
        label: "Opening moment",
        cn: "开场时刻",
        hint: "the second the player arrives"
      },
      {
        key: "moment.normal_life",
        label: "Normal life, just broken",
        cn: "常态与打破",
        hint: "his routine, and what broke it"
      },
      {
        key: "moment.unknown",
        label: "What he does not know yet",
        cn: "他还不知道什么",
        hint: "so the AI does not let him know it",
        advanced: true
      }
    ]
  },
  {
    id: "backstory",
    name: "Backstory",
    cn: "前史",
    sub: "The one event that made him",
    out: "two lines of description, lorebook",
    questions: [
      {
        key: "backstory.one_event",
        label: "The one event",
        cn: "那一件事",
        hint: "a scene, not a life story"
      },
      {
        key: "backstory.secret",
        label: "Secret",
        cn: "秘密",
        hint: "who knows it, and when it slips",
        advanced: true
      }
    ]
  },
  {
    id: "character",
    name: "Character",
    cn: "人物",
    sub: "Looks, want, fear, flaw, behaviour",
    out: "description, personality",
    questions: [
      {
        key: "character.looks",
        label: "Looks",
        cn: "外貌",
        hint: "two or three things you remember"
      },
      {
        key: "character.want_fear",
        label: "Want and fear",
        cn: "想要与害怕",
        hint: "they should pull against each other"
      },
      {
        key: "character.flaw",
        label: "Flaw or trouble",
        cn: "缺陷或麻烦",
        hint: "what keeps making his life harder"
      },
      {
        key: "character.when_then",
        label: "When X, he does Y",
        cn: "当…时，他会…",
        hint: "three pairs, one for when he is cornered"
      },
      {
        key: "character.false_belief",
        label: "False belief",
        cn: "错误信念",
        hint: "what he has wrong about himself or the world",
        advanced: true
      }
    ]
  },
  {
    id: "voice",
    name: "Voice",
    cn: "声音",
    sub: "How he sounds, shown and not described",
    out: "example dialogue, character's note",
    questions: [
      {
        key: "voice.sample_lines",
        label: "Sample lines",
        cn: "几句台词",
        hint: "greeting, annoyed, kind, refusing, what he cares about"
      },
      {
        key: "voice.register_shifts",
        label: "Register, and what shifts it",
        cn: "语域与变化",
        hint: "how he talks by default, and what changes it"
      },
      {
        key: "voice.calls_you",
        label: "What he calls you",
        cn: "称呼",
        hint: "in Chinese cards: also how he refers to himself"
      },
      {
        key: "voice.habits",
        label: "Habits with triggers",
        cn: "带触发的小习惯",
        hint: "one verbal, one physical, one reaction",
        advanced: true
      }
    ]
  },
  {
    id: "bonds",
    name: "Bonds",
    cn: "关系",
    sub: "Him, you, and everyone else",
    out: "description, scenario, lorebook",
    questions: [
      {
        key: "bonds.him_you",
        label: "Him and you",
        cn: "他和你",
        hint: "his side only; never describe the player"
      },
      {
        key: "bonds.tie",
        label: "Why they cannot walk away",
        cn: "为什么走不开",
        hint: "what keeps the two in the same room"
      },
      {
        key: "bonds.ally_rival",
        label: "One ally, one rival",
        cn: "一个帮手，一个对头",
        hint: "give each a name"
      }
    ]
  },
  {
    id: "hooks",
    name: "Hooks",
    cn: "钩子",
    sub: "Ways the story can go",
    out: "first message, lorebook",
    questions: [
      {
        key: "hooks.wrong",
        label: "What is wrong at the start",
        cn: "开场冲突",
        hint: "something must force them to talk"
      },
      {
        key: "hooks.three",
        label: "Three different hooks",
        cn: "三个不同的钩子",
        hint: "pick from: a person, a secret, a debt, an enemy, an object"
      },
      {
        key: "hooks.standing_dilemma",
        label: "Standing dilemma",
        cn: "长期两难",
        hint: "two things he wants and cannot have together",
        advanced: true
      }
    ]
  },
  {
    id: "opening",
    name: "Opening",
    cn: "开场",
    sub: "The first message sets the style",
    out: "first message, health report",
    questions: [
      {
        key: "opening.already_happening",
        label: "Already happening",
        cn: "已经在发生什么",
        hint: "start in the middle of something"
      },
      {
        key: "opening.handoff",
        label: "What he hands to you",
        cn: "最后递给玩家什么",
        hint: "end on an event, a question or a choice"
      },
      {
        key: "opening.playtest",
        label: "What should the playtest check",
        cn: "试玩想查什么",
        hint: "pick any",
        advanced: true
      }
    ]
  }
];

export const QUESTIONS = CHAPTERS.flatMap((c, ci) => c.questions.map(q => ({ ...q, chapter: ci })));
