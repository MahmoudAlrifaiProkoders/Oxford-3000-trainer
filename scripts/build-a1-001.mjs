/**
 * Builds src/data/batches/a1-001.json from:
 * - oxford-3000-raw.json (first 100 A1 entries in PDF order)
 * - scripts/.a1-100-ipa.json (CMUdict en-US IPA)
 * - Curated Arabic meanings, English definitions, and natural example sentences
 */
import fs from 'node:fs';
import path from 'node:path';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const RAW_PATH = path.join(WORKSPACE, 'oxford-3000-raw.json');
const IPA_PATH = path.join(WORKSPACE, 'scripts', '.a1-100-ipa.json');
const OUT_DIR = path.join(WORKSPACE, 'src', 'data', 'batches');
const OUT_PATH = path.join(OUT_DIR, 'a1-001.json');

function slugify(value) {
  return value
    .replace(/[\u2018\u2019\u02BC]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildCardId(entry, senseOrder = 1) {
  const parts = [entry.level.toLowerCase(), slugify(entry.word)];
  if (entry.homograph !== undefined && entry.homograph !== null) {
    parts.push(`h${entry.homograph}`);
  }
  if (entry.senseNote) {
    const ns = slugify(entry.senseNote);
    if (ns) parts.push(`s_${ns}`);
  }
  const posSlug = [...entry.pos].map(slugify).filter(Boolean).sort().join('-');
  if (posSlug) parts.push(posSlug);
  parts.push(String(senseOrder));
  return parts.join('__');
}

// [arabic, definitionEn, exampleEn, altSpellings?]
const CONTENT = {
  'a, an': ['أداة تنكير (مفرد)', 'used before a singular countable noun when referring to it for the first time', 'I bought a notebook and an umbrella before the trip started.', ['a', 'an']],
  'about': ['عن / حول / تقريباً', 'on the subject of something; approximately', 'We talked about our weekend plans for nearly an hour.'],
  'above': ['فوق / أعلى من', 'at or to a higher place or level than something else', 'The picture hangs just above the wooden sofa.'],
  'across': ['عبر / إلى الجهة الأخرى', 'from one side of something to the other', 'They walked across the bridge just before sunset.'],
  'action': ['فعل / حركة / إجراء', 'the process of doing something to achieve a goal', 'We need to take quick action before the problem gets worse.'],
  'activity': ['نشاط', 'something that you do for enjoyment or a particular purpose', 'Swimming is my favorite summer activity on weekends.'],
  'actor': ['ممثل', 'a person who performs in plays, movies, or television shows', 'The main actor gave a very believable performance in the film.'],
  'actress': ['ممثلة', 'a woman who performs in plays, movies, or television shows', 'The young actress won an award for her first leading role.'],
  'add': ['يضيف / يجمع', 'to put something together with something else to increase it', 'Please add a little salt to the soup before serving it.'],
  'address': ['عنوان', 'the details of the place where someone lives or works', 'Send me your new address so I can mail the letter.'],
  'adult': ['بالغ / راشد', 'a fully grown person who is no longer a child', 'Every adult in the room agreed with the final decision.'],
  'advice': ['نصيحة (غير معدود)', 'an opinion or suggestion about what someone should do', 'She gave me useful advice before my job interview.'],
  'afraid': ['خائف', 'feeling fear or worry about something', 'He was afraid of speaking in front of a large crowd.'],
  'after': ['بعد', 'later than a particular time or event', 'We can go for coffee after the meeting finishes.'],
  'afternoon': ['بعد الظهر', 'the part of the day between noon and early evening', 'I usually feel tired in the middle of the afternoon.'],
  'again': ['مرة أخرى', 'one more time; returning to an earlier state', 'Could you say that phone number again more slowly?'],
  'age': ['عمر / سنّ', 'the number of years a person has lived or a thing has existed', 'She started learning the piano at the age of seven.'],
  'ago': ['مضى / قبل الآن', 'used to show how far in the past something happened', 'We moved to this neighborhood three years ago.'],
  'agree': ['يوافق', 'to have the same opinion as someone else', 'Most of the team did not agree with the new schedule.'],
  'air': ['هواء', 'the invisible gas around the Earth that we breathe', 'Let us open the window and get some fresh air.'],
  'airport': ['مطار', 'a place where planes take off and land, with buildings for passengers', 'We arrived at the airport two hours before our flight.'],
  'all': ['كل / جميع', 'the whole number or amount of something', "All the seats on the train were taken by nine o'clock."],
  'also': ['أيضاً', 'in addition; too', 'She speaks Arabic fluently and also reads French very well.'],
  'always': ['دائماً', 'at all times; on every occasion', 'He always checks his email before leaving the office.'],
  'amazing': ['مذهل / رائع', 'very surprising, especially in a way that makes you admire it', 'The view from the top of the mountain was amazing.'],
  'and': ['و', 'used to connect words, phrases, or sentences together', 'I bought bread, cheese, and tomatoes on my way home.'],
  'angry': ['غاضب', 'feeling strong annoyance or displeasure', 'She was angry because nobody had told her about the delay.'],
  'animal': ['حيوان', 'a living creature that is not a human or a plant', 'The desert is home to many wild animals at night.'],
  'another': ['آخر / واحد إضافي', 'one more person or thing of the same kind', 'Would you like another cup of tea before you leave?'],
  'answer': ['جواب / يجيب', 'a reply to a question; to reply to a question or message', 'He did not know the answer, so he raised his hand to ask.'],
  'any': ['أي / بعض (في النفي والسؤال)', 'used to refer to one or some things without saying which', 'Do you have any questions about the new project?'],
  'anyone': ['أي شخص', 'any person at all', 'Please let me know if anyone calls while I am out.'],
  'anything': ['أي شيء', 'any thing at all', 'I have not heard anything from them since Tuesday.'],
  'apartment': ['شقة', 'a set of rooms for living in, usually on one floor of a building', 'They rented a quiet apartment near the city park.'],
  'apple': ['تفاحة', 'a round fruit with red, green, or yellow skin and crisp white flesh', 'She packed a fresh green apple inside her lunch bag.'],
  'April': ['نيسان / أبريل', 'the fourth month of the year', 'The weather usually gets warmer toward the end of April.'],
  'area': ['منطقة / مساحة', 'a part of a town, country, or world; the size of a surface', 'This area of the city is known for its old bookstores.'],
  'arm': ['ذراع', 'the long part of the body between the shoulder and the hand', 'He carried two heavy grocery bags under one arm.'],
  'around': ['حول / تقريباً', 'in a circle or on all sides; approximately', 'We sat around the table and talked until midnight.'],
  'arrive': ['يصل', 'to reach a place at the end of a journey', 'The bus should arrive at the main station in ten minutes.'],
  'art': ['فن', 'the expression of ideas and feelings through painting, drawing, or music', 'She enjoys visiting small museums to look at modern art.'],
  'article': ['مقالة / مقال', 'a piece of writing on a particular subject in a newspaper or online', 'I read an interesting article about sleep habits this morning.'],
  'artist': ['فنان / رسام', 'a person who creates paintings, drawings, or other works of art', 'A local artist painted the bright mural on that wall.'],
  'as': ['كـ / مثل / كما', "used to compare things or describe someone's role or job", 'She works as a translator for a small publishing company.'],
  'ask': ['يسأل / يطلب', 'to say or write a question, or request something', 'Do not hesitate to ask if you need help with the form.'],
  'at': ['في / عند', 'used to indicate a specific place, time, or point', 'We agreed to meet at the cafe beside the library.'],
  'August': ['آب / أغسطس', 'the eighth month of the year', 'Many families travel to the coast during August.'],
  'aunt': ['عمة / خالة', "the sister of your father or mother, or your uncle's wife", 'My aunt taught me how to bake bread when I was young.'],
  'autumn': ['خريف', 'the season between summer and winter when leaves fall from trees', 'The parks look colorful in autumn as the leaves turn yellow.'],
  'away': ['بعيداً', 'to or at a distance from a particular place or person', 'The nearest pharmacy is about ten minutes away on foot.'],
  'baby': ['رضيع / طفل صغير', 'a very young child who cannot walk or talk yet', 'The baby finally fell asleep after listening to soft music.'],
  'back': ['ظهر / إلى الوراء', 'the rear part of the body; returning to a previous place or state', 'I left my keys at home, so I had to go back.'],
  'bad': ['سيئ', 'of poor quality, unpleasant, or not good', 'The road was closed because of the bad weather last night.'],
  'bag': ['حقيبة / كيس', 'a container made of cloth, leather, or plastic used to carry things', 'Remember to put your charger inside your travel bag.'],
  'ball': ['كرة', 'a round object used in games and sports', 'The children kicked the ball across the empty field.'],
  'banana': ['موزة', 'a long curved fruit with yellow skin and soft sweet flesh', 'I usually eat a banana before going for a morning walk.'],
  'band': ['فرقة موسيقية', 'a small group of musicians who play popular music together', 'A live band played softly in the corner of the restaurant.'],
  'bank': ['مصرف / بنك', 'a place where people keep, borrow, and exchange money', 'I need to visit the bank before it closes at four.'],
  'bath': ['حوض استحمام / استحمام', 'a large container filled with water for washing the whole body; the act of washing your body in one', 'He took a warm bath to relax after a long shift.'],
  'bathroom': ['حمام', 'a room containing a bath or shower, a sink, and usually a toilet', 'The bathroom is at the end of the hall on your left.'],
  'be': ['يكون', 'to exist, happen, or have a particular state or quality', 'It will be much easier if we organize the list first.'],
  'beach': ['شاطئ', 'an area of sand or small stones beside the sea', 'We spent the whole Saturday reading by the beach.'],
  'beautiful': ['جميل', 'very pleasing to look at, listen to, or experience', 'They stayed in a small hotel overlooking a beautiful lake.'],
  'because': ['لأن', 'for the reason that', 'We canceled the picnic because dark clouds filled the sky.'],
  'become': ['يصبح', 'to start to be something or change into a new state', 'Over time, the small town became a busy tourist destination.'],
  'bed': ['سرير', 'a piece of furniture used for sleeping', 'I was so exhausted that I went straight to bed.'],
  'bedroom': ['غرفة نوم', 'a room used mainly for sleeping', 'The bedroom window faces east and gets morning sunlight.'],
  'beer': ['جعة / بيرة', 'an alcoholic drink made from grain, usually bitter in taste', 'They ordered two cold glasses of beer with their dinner.'],
  'before': ['قبل', 'earlier than a particular time, event, or action', 'Always lock the back door before going upstairs.'],
  'begin': ['يبدأ', 'to start doing something or start happening', 'The lecture will begin promptly at ten in the morning.'],
  'beginning': ['بداية', 'the first part or starting point of something', 'I missed the beginning of the movie because of traffic.'],
  'behind': ['خلف / وراء', 'at or toward the back of someone or something', 'There is a small garden hidden behind the old building.'],
  'believe': ['يصدّق / يؤمن بـ', 'to feel sure that something is true or real', 'Nobody could believe how fast the week had passed.'],
  'below': ['تحت / أسفل', 'at or to a lower level or position than something else', 'Temperatures often drop below zero during winter nights.'],
  'best': ['الأفضل', 'of the highest quality; better than all others', 'That was the best meal I have eaten all year.'],
  'better': ['أفضل', 'of higher quality or more suitable than something else', 'Your pronunciation sounds much better than it did last month.'],
  'between': ['بين', 'in the space, time, or amount that separates two things', 'The pharmacy sits between the bakery and the post office.'],
  'bicycle': ['دراجة هوائية', 'a two-wheeled vehicle that you ride by pushing pedals', 'He rides his bicycle to work whenever the weather is dry.'],
  'big': ['كبير', 'large in size, amount, or degree', 'They bought a big dining table for family gatherings.'],
  'bike': ['دراجة', 'a shorter, informal word for a bicycle', 'She parked her bike outside the library entrance.'],
  'bill': ['فاتورة', 'a written statement showing how much money you owe', 'We asked the waiter for the bill after finishing dessert.'],
  'bird': ['طائر', 'an animal with feathers and wings, most of which can fly', 'A small bird built a nest above our front window.'],
  'birthday': ['عيد ميلاد', 'the date on which a person was born, celebrated each year', 'We organized a surprise dinner for her birthday last Friday.'],
  'black': ['أسود', 'the darkest color, like the night sky without light', 'He prefers wearing a simple black jacket in winter.'],
  'blog': ['مدوّنة', 'a website where someone regularly writes articles or personal posts', 'She writes a popular blog about simple home cooking.'],
  'blonde': ['أشقر / شقراء', 'having pale yellow or golden hair', 'The boy with blonde hair sat near the front row.', ['blond']],
  'blue': ['أزرق', 'the color of a clear sky during the daytime', 'There was not a single cloud in the blue sky today.'],
  'boat': ['قارب', 'a small vehicle used for traveling across water', 'We took a small wooden boat across the calm river.'],
  'body': ['جسم / جسد', 'the whole physical structure of a person or animal', 'Regular exercise keeps both the body and mind healthy.'],
  'book': ['كتاب', 'a written or printed work with pages held together inside a cover', 'I always carry a book to read while waiting for the bus.'],
  'boot': ['حذاء طويل الساق / جزمة', 'a strong shoe that covers the foot and ankle, and sometimes the lower leg', 'Wear your waterproof boots because the path is still muddy.'],
  'bored': ['يشعر بالملل', 'feeling tired and impatient because nothing interests you', 'The children grew bored during the long train ride.'],
  'boring': ['مملّ', 'not interesting or exciting in any way', 'The speech was so boring that several people checked their phones.'],
  'born': ['وُلِد / مولود', 'brought into the world at the start of life', 'She was born in a small coastal town in the north.'],
  'both': ['كلا / كلتا / كلاهما', 'used to refer to two people or things together', 'Both roads lead directly to the main city square.'],
  'bottle': ['زجاجة / قنينة', 'a glass or plastic container with a narrow neck for holding liquids', 'Do not forget to bring a bottle of water on the hike.'],
  'box': ['صندوق / علبة', 'a container with flat sides, usually made of cardboard or wood', 'We packed all the old photographs into one large box.'],
  'boy': ['ولد / فتى', 'a male child or young teenager', 'The boy smiled proudly when he solved the puzzle alone.'],
  'boyfriend': ['حبيب / صديق (علاقة عاطفية)', 'a man or boy that someone has a romantic relationship with', 'She introduced her boyfriend to her parents during dinner.'],
  'bread': ['خبز', 'a basic food made from flour and water mixed and baked', 'The bakery down the street sells fresh warm bread every morning.'],
};

// Explicit IPA overrides approved by the user:
// - Function words use strong forms only
// - advice uses schwa reduction; August uses /ɔː/ for cot-caught consistency
// (Compound/prefix syllable breaks like bathroom, bedroom, address now come directly from the fixed converter.)
const IPA_OVERRIDES = {
  'a, an': '/eɪ/, /æn/',
  advice: '/ədˈvaɪs/',
  and: '/ænd/',
  as: '/æz/',
  at: '/æt/',
  August: '/ˈɔːɡəst/',
};

function main() {
  const raw = JSON.parse(fs.readFileSync(RAW_PATH, 'utf8'));
  const ipaMap = JSON.parse(fs.readFileSync(IPA_PATH, 'utf8'));
  const batch = raw.entries.filter((e) => e.level === 'A1').slice(0, 100);

  const cards = batch.map((entry) => {
    const c = CONTENT[entry.word];
    if (!c) throw new Error(`Missing content for "${entry.word}"`);
    const ipaInfo = ipaMap[entry.word];
    if (!ipaInfo) throw new Error(`Missing CMUdict IPA for "${entry.word}"`);

    const [arabic, definitionEn, exampleEn, altSpellings = []] = c;
    return {
      id: buildCardId(entry, 1),
      word: entry.word,
      altSpellings,
      pos: entry.pos,
      level: entry.level,
      senseOrder: 1,
      ipa: IPA_OVERRIDES[entry.word] ?? ipaInfo.ipa,
      arabic,
      definitionEn,
      exampleEn,
      // `verified` is strictly true ONLY after the user personally checks the card.
      // Agent review does not set `verified: true`.
      verified: false,
    };
  });

  // Verify zero duplicate IDs in batch
  const ids = new Set(cards.map((c) => c.id));
  if (ids.size !== cards.length) {
    throw new Error(`Duplicate IDs found in batch! ${ids.size} unique vs ${cards.length}`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(cards, null, 2), 'utf8');
  console.log(`Wrote ${cards.length} cards to ${OUT_PATH}`);
}

main();
