// The 10 chapters of the Story Bible. Generated from ui-prototypes/src/S.js, then edited by hand.
// key: stable id saved in drafts and in the card (extensions.cardsmith); never rename one.
export const CHAPTERS = [
  {
    id: "spark",
    name: "Idea",
    cn: "想法",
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
        label: "What makes it fun",
        cn: "好玩在哪里",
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
    name: "How it plays",
    cn: "玩法",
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
        hint: "how much of their thoughts we see"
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
    name: "Setting",
    cn: "背景",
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
    name: "Scene",
    cn: "场面",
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
        hint: "their routine, and what broke it"
      },
      {
        key: "moment.unknown",
        label: "What they do not know yet",
        cn: "角色还不知道什么",
        hint: "so the AI does not let them know it",
        advanced: true
      }
    ]
  },
  {
    id: "backstory",
    name: "Backstory",
    cn: "经历",
    sub: "The one event that made them",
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
        hint: "what keeps making their life harder"
      },
      {
        key: "character.when_then",
        label: "How they react",
        cn: "遇到事会怎么做",
        hint: "when X, they do Y: three pairs, one for when they are cornered"
      },
      {
        key: "character.false_belief",
        label: "False belief",
        cn: "错误信念",
        hint: "what they have wrong about themselves or the world",
        advanced: true
      }
    ]
  },
  {
    id: "voice",
    name: "Voice",
    cn: "说话方式",
    sub: "How they sound, shown and not described",
    out: "example dialogue, character's note",
    questions: [
      {
        key: "voice.sample_lines",
        label: "Sample lines",
        cn: "几句台词",
        hint: "greeting, annoyed, kind, refusing, what they care about"
      },
      {
        key: "voice.register_shifts",
        label: "How they talk, and when it changes",
        cn: "平时怎么说话，什么时候会变",
        hint: "how they talk by default, and what changes it"
      },
      {
        key: "voice.calls_you",
        label: "What they call you",
        cn: "称呼",
        hint: "in Chinese cards: also how they refer to themselves"
      },
      {
        key: "voice.habits",
        label: "Habits, and when they show",
        cn: "小习惯，什么时候会出现",
        hint: "one verbal, one physical, one reaction",
        advanced: true
      }
    ]
  },
  {
    id: "bonds",
    name: "Relationships",
    cn: "关系",
    sub: "The two of you, and everyone else",
    out: "description, scenario, lorebook",
    questions: [
      {
        key: "bonds.him_you",
        label: "The two of you",
        cn: "和你的关系",
        hint: "their side only; never describe the player"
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
    name: "Plot",
    cn: "剧情线索",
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
        label: "Three plot threads",
        cn: "三条剧情线索",
        hint: "three different kinds; pick from: a person, a secret, a debt, an enemy, an object"
      },
      {
        key: "hooks.standing_dilemma",
        label: "Standing dilemma",
        cn: "长期两难",
        hint: "two things they want and cannot have together",
        advanced: true
      }
    ]
  },
  {
    id: "opening",
    name: "Opening",
    cn: "开场白",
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
        label: "Where the opening stops",
        cn: "开场白停在哪里",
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

// The World Bible: the same ten-chapter shape, for a setting instead of one character.
// It becomes a lorebook file (and, later, a narrator card). Keys start with "w_" and are never renamed.
export const WORLD_CHAPTERS = [
  {
    "id": "w_spark",
    "name": "Idea",
    "cn": "想法",
    "sub": "The world in one sentence",
    "out": "the overview entry",
    "questions": [
      {
        "key": "w_spark.pitch",
        "label": "The world",
        "cn": "这个世界",
        "hint": "where, when, what makes it different"
      },
      {
        "key": "w_spark.tone",
        "label": "Tone and genre",
        "cn": "基调与类型",
        "hint": "how it should feel to play in"
      },
      {
        "key": "w_spark.daily",
        "label": "What you do here",
        "cn": "在这里做什么",
        "hint": "what a player does day to day"
      },
      {
        "key": "w_spark.contrast",
        "label": "Built-in contrast",
        "cn": "自带的反差",
        "hint": "the irony inside the world",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_contract",
    "name": "How it's told",
    "cn": "讲法",
    "sub": "How stories here are told",
    "out": "the tone and limits every entry keeps",
    "questions": [
      {
        "key": "w_contract.narration",
        "label": "Narration",
        "cn": "叙述格式",
        "hint": "person, tense, reply length"
      },
      {
        "key": "w_contract.player_room",
        "label": "The player's room",
        "cn": "玩家的空间",
        "hint": "how much the narrator may decide for the player"
      },
      {
        "key": "w_contract.content_limits",
        "label": "Content limits",
        "cn": "内容边界",
        "hint": "what never appears, what fades to black",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_rules",
    "name": "Rules",
    "cn": "规则",
    "sub": "What is unlike our world",
    "out": "always-on rule entries",
    "questions": [
      {
        "key": "w_rules.differences",
        "label": "3 to 5 differences",
        "cn": "和现实不同的地方",
        "hint": "magic, technology, laws of nature, society"
      },
      {
        "key": "w_rules.costs",
        "label": "Limits and costs",
        "cn": "限制与代价",
        "hint": "what each one cannot do, and what it costs"
      },
      {
        "key": "w_rules.who_cannot",
        "label": "Who is left out",
        "cn": "谁用不了",
        "hint": "who cannot use it, and how they get by",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_places",
    "name": "Places",
    "cn": "地点",
    "sub": "Where stories happen",
    "out": "place entries",
    "questions": [
      {
        "key": "w_places.list",
        "label": "3 to 6 places",
        "cn": "三到六个地方",
        "hint": "for each: what you see and hear, who is there"
      },
      {
        "key": "w_places.danger",
        "label": "Danger or chance",
        "cn": "危险或机会",
        "hint": "one danger or opportunity in each place"
      },
      {
        "key": "w_places.travel",
        "label": "Getting around",
        "cn": "怎么来往",
        "hint": "how long it takes, what is on the road",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_powers",
    "name": "Powers",
    "cn": "势力",
    "sub": "Who wants what",
    "out": "faction entries",
    "questions": [
      {
        "key": "w_powers.factions",
        "label": "2 to 4 factions",
        "cn": "两到四个势力",
        "hint": "for each: who leads it and what it wants"
      },
      {
        "key": "w_powers.next_move",
        "label": "Their next move",
        "cn": "下一步",
        "hint": "what each does next if nobody stops it"
      },
      {
        "key": "w_powers.methods",
        "label": "Their methods",
        "cn": "手段",
        "hint": "how each gets what it wants, and who it hurts",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_people",
    "name": "People",
    "cn": "人物",
    "sub": "Who the player will meet",
    "out": "character entries",
    "questions": [
      {
        "key": "w_people.npcs",
        "label": "4 to 8 people",
        "cn": "四到八个人",
        "hint": "for each: role, what they want, which side"
      },
      {
        "key": "w_people.voices",
        "label": "How they talk",
        "cn": "说话方式",
        "hint": "one speech habit each, so they sound different"
      },
      {
        "key": "w_people.soft_spots",
        "label": "Secrets and soft spots",
        "cn": "秘密与软肋",
        "hint": "one per person",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_past",
    "name": "Past",
    "cn": "往事",
    "sub": "What still matters from before",
    "out": "history entries and a hidden secret",
    "questions": [
      {
        "key": "w_past.events",
        "label": "1 to 3 past events",
        "cn": "一到三件往事",
        "hint": "that people still argue about"
      },
      {
        "key": "w_past.hidden_truth",
        "label": "The hidden truth",
        "cn": "隐藏的真相",
        "hint": "what really happened, who knows, when it surfaces"
      }
    ]
  },
  {
    "id": "w_daily",
    "name": "Daily life",
    "cn": "日常",
    "sub": "How people live",
    "out": "custom and term entries",
    "questions": [
      {
        "key": "w_daily.money_food",
        "label": "Money, food, travel",
        "cn": "钱、吃、出行",
        "hint": "what things cost, what people eat, how they get around"
      },
      {
        "key": "w_daily.customs",
        "label": "Customs and taboos",
        "cn": "习俗与禁忌",
        "hint": "what an outsider gets wrong"
      },
      {
        "key": "w_daily.words",
        "label": "Words they use",
        "cn": "他们的用词",
        "hint": "slang, titles, invented words"
      },
      {
        "key": "w_daily.unknown",
        "label": "What does not exist",
        "cn": "不存在的东西",
        "hint": "knowledge and technology this world lacks",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_player",
    "name": "Player",
    "cn": "玩家",
    "sub": "Who the player is here",
    "out": "the overview and plot thread entries",
    "questions": [
      {
        "key": "w_player.role",
        "label": "Who the player is",
        "cn": "玩家是谁",
        "hint": "a role in this world, not a personality"
      },
      {
        "key": "w_player.troubles",
        "label": "3 starting troubles",
        "cn": "三个起始麻烦",
        "hint": "pick from: a person, a debt, an enemy, a job, a secret"
      },
      {
        "key": "w_player.reaction",
        "label": "How the world reacts",
        "cn": "世界怎么看玩家",
        "hint": "who helps, who distrusts, and why",
        "advanced": true
      }
    ]
  },
  {
    "id": "w_opening",
    "name": "Opening",
    "cn": "开场",
    "sub": "The first scene",
    "out": "the plot thread entries",
    "questions": [
      {
        "key": "w_opening.scene",
        "label": "The first scene",
        "cn": "第一幕",
        "hint": "where, who is there, what just happened"
      },
      {
        "key": "w_opening.choice",
        "label": "The first choice",
        "cn": "第一个选择",
        "hint": "what the player must decide right away"
      }
    ]
  }
];

export const WORLD_QUESTIONS = WORLD_CHAPTERS.flatMap((c, ci) => c.questions.map(q => ({ ...q, chapter: ci, kind: 'world' })));

/** The chapters and questions of one kind of bible: 'card' (a character) or 'world'. */
export const chaptersOf = (kind) => (kind === 'world' ? WORLD_CHAPTERS : CHAPTERS);
export const questionsOf = (kind) => (kind === 'world' ? WORLD_QUESTIONS : QUESTIONS);

