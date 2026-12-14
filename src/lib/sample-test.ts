import type { TestContent } from "./test-schema";

/**
 * A short original sample test (not taken from any published IELTS book).
 * Used by the seed script and as the starting template in the test editor.
 */
export const SAMPLE_TEST: TestContent = {
  format: "ielts",
  listening: {
    durationMinutes: 10,
    // The teacher plays the recording through the classroom speakers (from the test editor).
    classroomMode: true,
    parts: [
      {
        title: "Part 1",
        audioUrl: "/samples/listening-part1.wav",
        groups: [
          {
            type: "gap",
            title: "Riverside Sports Centre — Membership Form",
            instructions: "Complete the form below. Write ONE WORD AND/OR A NUMBER for each answer.",
            questions: [
              { n: 1, prompt: "Surname: ___", answer: "Pemberton" },
              { n: 2, prompt: "Address: ___ Hillside Road", answer: "42" },
              { n: 3, prompt: "Phone number: ___", answer: ["07700 918456", "07700918456"] },
              { n: 4, prompt: "Type of membership: ___", answer: ["off-peak", "off peak"] },
              { n: 5, prompt: "Monthly cost: £___", answer: "32" },
              { n: 6, prompt: "Wants to join: ___ lessons", answer: "swimming" },
            ],
          },
          {
            type: "mcq",
            instructions: "Choose the correct letter, A, B or C.",
            questions: [
              {
                n: 7,
                prompt: "On which day are the adult swimming classes held?",
                options: ["Tuesday", "Thursday", "Saturday"],
                answer: "B",
              },
              {
                n: 8,
                prompt: "How did the caller hear about the centre?",
                options: ["from an online advert", "from her neighbour", "from a local newspaper"],
                answer: "B",
              },
              {
                n: 9,
                prompt: "What must she bring on her first visit?",
                options: ["photo identification", "a towel", "a medical certificate"],
                answer: "A",
              },
              {
                n: 10,
                prompt: "Where should she park?",
                options: ["in the main car park", "on the street", "behind the library"],
                answer: "C",
              },
            ],
          },
        ],
      },
    ],
  },
  reading: {
    durationMinutes: 20,
    passages: [
      {
        title: "Rooftop Farming in the Modern City",
        subtitle:
          "You should spend about 20 minutes on Questions 1–13, which are based on Reading Passage 1 below.",
        labelled: true,
        paragraphs: [
          "For most of the twentieth century, city roofs were seen as little more than a place for water tanks and air-conditioning units. Today, however, a growing number of urban planners regard them as valuable land. In cities such as Singapore, Montreal and Berlin, flat rooftops are being converted into productive gardens that grow vegetables, herbs and even fruit trees. Supporters argue that, in a world where cities continue to expand, using this neglected space to produce food simply makes sense.",
          "The environmental benefits are considerable. A layer of soil and plants acts as insulation, keeping buildings cooler in summer and warmer in winter. One study conducted in Toronto found that a planted roof reduced the energy needed for cooling by up to 75 percent on the hottest days. Green roofs also absorb rainwater, which reduces the pressure on city drainage systems during storms and lowers the risk of flooding in the streets below.",
          "Yet rooftop farming is not without its difficulties. The most serious is weight. Wet soil is extremely heavy, and many older buildings were never designed to carry such a load. Before any garden can be installed, an engineer must examine the structure, and in some cases expensive reinforcement is required. To reduce the problem, many projects now use lightweight growing materials or hydroponic systems, in which plants grow in water containing nutrients rather than in soil.",
          "Economic questions also remain. Commercial rooftop farms in New York and Chicago have shown that it is possible to make a profit, but only by selling high-value crops such as salad leaves and herbs to restaurants. Staple crops like wheat or potatoes require far more space than any roof can provide, so rooftop agriculture is unlikely to replace traditional farming. Instead, its value lies in supplying fresh produce that travels only a few metres from where it is grown to where it is eaten.",
          "Perhaps the greatest benefit, however, is social. Community rooftop gardens bring together neighbours who might otherwise never meet, and schools increasingly use them to teach children where their food comes from. In one London project, residents of a large housing estate now share responsibility for watering and harvesting, and organisers report that the scheme has helped to reduce feelings of isolation among elderly people. For many participants, the garden has become as much a meeting place as a source of food.",
        ],
        groups: [
          {
            type: "matching",
            instructions:
              "Reading Passage 1 has five paragraphs, A–E. Choose the correct heading for each paragraph from the list of headings below.",
            optionsTitle: "List of Headings",
            options: [
              { key: "i", text: "The limits of making money" },
              { key: "ii", text: "A new view of unused space" },
              { key: "iii", text: "Engineers reject a popular idea" },
              { key: "iv", text: "Advantages for buildings and the environment" },
              { key: "v", text: "Bringing people together" },
              { key: "vi", text: "The problem of heavy loads" },
              { key: "vii", text: "Government support for city farms" },
              { key: "viii", text: "The early history of hydroponics" },
            ],
            questions: [
              { n: 1, prompt: "Paragraph A", answer: "ii" },
              { n: 2, prompt: "Paragraph B", answer: "iv" },
              { n: 3, prompt: "Paragraph C", answer: "vi" },
              { n: 4, prompt: "Paragraph D", answer: "i" },
              { n: 5, prompt: "Paragraph E", answer: "v" },
            ],
          },
          {
            type: "tfng",
            instructions: "Do the following statements agree with the information given in Reading Passage 1?",
            questions: [
              {
                n: 6,
                prompt:
                  "A study in Toronto showed that a planted roof could cut cooling energy by three quarters on very hot days.",
                answer: "TRUE",
              },
              {
                n: 7,
                prompt: "All older buildings must be strengthened before a rooftop garden is added.",
                answer: "FALSE",
              },
              {
                n: 8,
                prompt: "Hydroponic systems produce larger crops than soil-based systems.",
                answer: "NOT GIVEN",
              },
              {
                n: 9,
                prompt: "Profitable rooftop farms depend on selling expensive crops to restaurants.",
                answer: "TRUE",
              },
            ],
          },
          {
            type: "gap",
            instructions:
              "Complete the sentences below. Choose NO MORE THAN TWO WORDS from the passage for each answer.",
            questions: [
              { n: 10, prompt: "Planted roofs reduce the risk of ___ by absorbing rainwater.", answer: "flooding" },
              {
                n: 11,
                prompt: "Staple crops cannot be grown on roofs because they need far more ___.",
                answer: "space",
              },
              { n: 12, prompt: "Schools use rooftop gardens to show ___ where food comes from.", answer: "children" },
              {
                n: 13,
                prompt: "A London scheme has reduced feelings of ___ among elderly residents.",
                answer: "isolation",
              },
            ],
          },
        ],
      },
    ],
  },
  writing: {
    durationMinutes: 60,
    tasks: [
      {
        prompt:
          "The chart below shows the percentage of household waste that was recycled in four countries in 2005 and 2020.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.",
        imageUrl: "/samples/writing-task1-chart.svg",
        minWords: 150,
      },
      {
        prompt:
          "Some people believe that university education should be free for all students, while others think that students should pay for their own tuition.\n\nDiscuss both these views and give your own opinion.\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience.\n\nWrite at least 250 words.",
        minWords: 250,
      },
    ],
  },
};

/**
 * Starting point for a Speaking section taken on the computer (inserted by the
 * test editor's "Speaking on computer" checkbox). Simple questions suit A1–A2 learners.
 */
export const SAMPLE_SPEAKING: NonNullable<TestContent["speaking"]> = {
  durationMinutes: 15,
  parts: [
    {
      title: "Part 1 — About you",
      instructions: "Answer each question in two or three sentences.",
      prepSeconds: 0,
      answerSeconds: 45,
      questions: [
        { n: 1, prompt: "What is your name, and where are you from?" },
        { n: 2, prompt: "Do you work, or are you a student? Tell me about it." },
        { n: 3, prompt: "What do you like to do at the weekend?" },
      ],
    },
    {
      title: "Part 2 — Long turn",
      instructions: "You have one minute to prepare. Then speak for up to two minutes.",
      prepSeconds: 60,
      answerSeconds: 120,
      questions: [
        {
          n: 4,
          prompt:
            "Describe your favourite place in your city.\nYou should say:\n• where it is\n• what you can do there\n• who you go there with\nand explain why you like it.",
        },
      ],
    },
    {
      title: "Part 3 — Discussion",
      instructions: "Give longer answers with reasons and examples.",
      prepSeconds: 0,
      answerSeconds: 60,
      questions: [
        { n: 5, prompt: "Why do people like to spend time in parks and gardens?" },
        { n: 6, prompt: "How has your city changed in the last ten years?" },
      ],
    },
  ],
};

/**
 * A short General English course test (points instead of bands): five sections of
 * 20 points each, in the style of a university assignment. Starting point in the editor.
 */
export const SAMPLE_GENERAL: TestContent = {
  format: "general",
  listening: {
    durationMinutes: 15,
    points: 20,
    classroomMode: true,
    parts: [
      {
        title: "Part 1",
        groups: [
          {
            type: "mcq",
            instructions: "Listen to two friends in a café. Choose A, B or C.",
            questions: [
              { n: 1, prompt: "Sara usually drinks ___.", options: ["tea", "coffee", "juice"], answer: "B" },
              { n: 2, prompt: "They meet every ___.", options: ["Monday", "Friday", "Sunday"], answer: "C" },
            ],
          },
          {
            type: "matching",
            instructions: "Listen to three people. Match each speaker with a sentence.",
            options: [
              { key: "A", text: "lost a phone on holiday." },
              { key: "B", text: "cooked dinner for the family." },
              { key: "C", text: "watched a film at home." },
            ],
            questions: [
              { n: 3, prompt: "Speaker 1", answer: "B" },
              { n: 4, prompt: "Speaker 2", answer: "C" },
              { n: 5, prompt: "Speaker 3", answer: "A" },
            ],
          },
        ],
      },
    ],
  },
  reading: {
    durationMinutes: 20,
    points: 20,
    passages: [
      {
        title: "A NEW SPORTS CENTRE",
        paragraphs: [
          "The new sports centre in Park Street opens on Saturday. It has a swimming pool, a gym and two tennis courts. Students pay half price from Monday to Friday.",
          "The café on the first floor sells sandwiches, fruit and cold drinks. There is a free car park behind the building.",
        ],
        labelled: false,
        groups: [
          {
            type: "mcq",
            instructions: "Read the text and choose A, B or C.",
            questions: [
              { n: 1, prompt: "The sports centre has a swimming pool.", options: ["True", "False", "Doesn't say"], answer: "A" },
              { n: 2, prompt: "The café is on the ground floor.", options: ["True", "False", "Doesn't say"], answer: "B" },
            ],
          },
          {
            type: "gap",
            instructions: "Answer the questions. Write ONE word.",
            questions: [
              { n: 3, prompt: "Which day does the centre open? ___", answer: "Saturday" },
              { n: 4, prompt: "Where is the car park? ___ the building", answer: "behind" },
            ],
          },
        ],
      },
    ],
  },
  grammar: {
    durationMinutes: 15,
    points: 20,
    parts: [
      {
        title: "Grammar",
        groups: [
          {
            type: "mcq",
            instructions: "Choose the correct word.",
            questions: [
              { n: 1, prompt: "There isn't ___ milk in the fridge.", options: ["some", "any"], answer: "B" },
              { n: 2, prompt: "She doesn't have ___ free time.", options: ["much", "many"], answer: "A" },
            ],
          },
          {
            type: "gap",
            instructions: "Complete the sentences. Use the past simple form of the verb in brackets.",
            questions: [
              { n: 3, prompt: "We ___ (go) to the beach yesterday.", answer: "went" },
              { n: 4, prompt: "I ___ (not see) the film.", answer: ["didn't see", "did not see"] },
            ],
          },
        ],
      },
    ],
  },
  vocabulary: {
    durationMinutes: 10,
    points: 20,
    parts: [
      {
        title: "Vocabulary",
        groups: [
          {
            type: "gap",
            instructions: "Write the past simple form of the verbs.",
            questions: [
              { n: 1, prompt: "buy ___", answer: "bought" },
              { n: 2, prompt: "take ___", answer: "took" },
            ],
          },
          {
            type: "mcq",
            instructions: "Choose the correct word.",
            questions: [
              { n: 3, prompt: "a ___ of jam", options: ["jar", "carton"], answer: "A" },
              { n: 4, prompt: "a ___ of crisps", options: ["packet", "tin"], answer: "A" },
            ],
          },
        ],
      },
    ],
  },
  writing: {
    durationMinutes: 30,
    tasks: [
      {
        prompt:
          "MY BEST HOLIDAY\n\nWrite a short blog post about your best holiday. Use the past simple.\n\n• Where did you go and who were you with?\n• What did you do there?\n• Why was it special?",
        minWords: 70,
        maxWords: 100,
      },
    ],
    rubric: [
      { name: "Task Achievement", max: 5 },
      { name: "Grammar", max: 5 },
      { name: "Vocabulary and Spelling", max: 5 },
      { name: "Punctuation", max: 5 },
    ],
  },
};

/** Academic English: multiple choice (80 points) and an essay (4 × 5 = 20 points). The Word template has the same test. */
export const SAMPLE_ACADEMIC: TestContent = {
  format: "academic",
  mcq: {
    durationMinutes: 40,
    points: 80,
    parts: [
      {
        title: "",
        groups: [
          {
            type: "mcq",
            instructions: "Choose the correct answer, A, B, C or D.",
            questions: [
              {
                n: 1,
                prompt: "Which sentence is the most suitable for an academic essay?",
                options: [
                  "Kids nowadays are always on their phones.",
                  "Many young people use smartphones every day.",
                  "I think phones are awesome!",
                  "Phones? Everybody's got one.",
                ],
                answer: "B",
              },
              {
                n: 2,
                prompt: "The results were unexpected; ___, the researchers repeated the experiment.",
                options: ["therefore", "although", "because", "despite"],
                answer: "A",
              },
              {
                n: 3,
                prompt: "What does a thesis statement do?",
                options: ["It lists the sources.", "It gives the main idea of the essay.", "It repeats the title.", "It thanks the reader."],
                answer: "B",
              },
              {
                n: 4,
                prompt: "The study ___ that sleep improves memory.",
                options: ["suggest", "suggesting", "suggests", "to suggest"],
                answer: "C",
              },
            ],
          },
        ],
      },
    ],
  },
  writing: {
    durationMinutes: 40,
    tasks: [
      {
        prompt: "Some people believe that university education should be free for everyone.\nTo what extent do you agree or disagree? Give reasons and examples.\nWrite 150-200 words.",
        minWords: 150,
        maxWords: 200,
      },
    ],
    rubric: [
      { name: "Task Achievement", max: 5 },
      { name: "Grammar", max: 5 },
      { name: "Vocabulary and Spelling", max: 5 },
      { name: "Punctuation", max: 5 },
    ],
  },
};

/** Education Society (ED110): words (20), multiple choice (20) and two questions (2 × 30 = 60). The Word template has the same test. */
export const SAMPLE_EDUCATION: TestContent = {
  format: "education",
  vocabulary: {
    durationMinutes: 10,
    points: 20,
    parts: [
      {
        title: "",
        groups: [
          {
            type: "gap",
            instructions: "So‘zlarni o‘zbek tiliga tarjima qiling.",
            questions: [
              { n: 1, prompt: "teacher", answer: ["o‘qituvchi", "muallim", "ustoz"] },
              { n: 2, prompt: "knowledge", answer: "bilim" },
              { n: 3, prompt: "family", answer: "oila" },
              { n: 4, prompt: "society", answer: "jamiyat" },
            ],
          },
        ],
      },
    ],
  },
  mcq: {
    durationMinutes: 15,
    points: 20,
    parts: [
      {
        title: "",
        groups: [
          {
            type: "mcq",
            instructions: "To‘g‘ri javobni tanlang.",
            questions: [
              {
                n: 1,
                prompt: "Maktabda davlat dasturi asosida o‘qib, attestat olish ta’limning qaysi turi?",
                options: ["Formal ta’lim", "Informal ta’lim", "Mustaqil ta’lim", "Oilaviy ta’lim"],
                answer: "A",
              },
              {
                n: 2,
                prompt: "O‘quvchi darsda xato javob berdi. O‘qituvchi uchun eng to‘g‘ri yo‘l qaysi?",
                options: [
                  "Uni sinf oldida tanqid qilish",
                  "Javobni e’tiborsiz qoldirish",
                  "Yo‘naltiruvchi savol bilan to‘g‘ri javobga olib kelish",
                  "Darhol past baho qo‘yish",
                ],
                answer: "C",
              },
            ],
          },
        ],
      },
    ],
  },
  writing: {
    durationMinutes: 60,
    tasks: [
      {
        prompt:
          "Javobni 3 qadamda yozing: vaziyat, tahlil (kurs tushunchasi + olim, tadqiqot yoki qonun), xulosa.\n\nSizga kuchli ta’sir qilgan o‘qituvchini eslang. U darsni qanday olib borar edi? Uning qaysi usulini o‘z darsingizda qo‘llaysiz?",
        minWords: 0,
      },
      {
        prompt:
          "Javobni 3 qadamda yozing: vaziyat, tahlil (kurs tushunchasi + olim, tadqiqot yoki qonun), xulosa.\n\nMaktabda kutubxonaga hech kim bormay qo‘ydi. Buning sabablari nimada? O‘quvchilarni kitobga qaytarish uchun ikki chora taklif qiling va asoslang.",
        minWords: 0,
      },
    ],
    rubric: [
      { name: "1-savol", max: 30 },
      { name: "2-savol", max: 30 },
    ],
  },
};
