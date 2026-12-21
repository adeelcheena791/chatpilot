/** Simple things in six languages, for the word questions of the quiz. */
const LANGS = ["en", "ur", "ur-Latn", "zh", "hi", "ar"];
const WORDS = `cat|بلی|billi|猫|बिल्ली|قطة
elephant|ہاتھی|haathi|大象|हाथी|فيل
fish|مچھلی|machhli|鱼|मछली|سمكة
snake|سانپ|saanp|蛇|साँप|ثعبان
butterfly|تتلی|titli|蝴蝶|तितली|فراشة
horse|گھوڑا|ghora|马|घोड़ा|حصان
camel|اونٹ|oont|骆驼|ऊँट|جمل
lion|شیر|sher|狮子|शेर|أسد
monkey|بندر|bandar|猴子|बंदर|قرد
rabbit|خرگوش|khargosh|兔子|खरगोश|أرنب
chicken|مرغی|murghi|鸡|मुर्गी|دجاجة
spider|مکڑی|makri|蜘蛛|मकड़ी|عنكبوت
sun|سورج|sooraj|太阳|सूरज|شمس
moon|چاند|chaand|月亮|चाँद|قمر
star|ستارہ|sitara|星星|तारा|نجمة
rain|بارش|barish|雨|बारिश|مطر
mountain|پہاڑ|pahar|山|पहाड़|جبل
river|دریا|darya|河|नदी|نهر
tree|درخت|darakht|树|पेड़|شجرة
flower|پھول|phool|花|फूल|زهرة
fire|آگ|aag|火|आग|نار
rainbow|قوس قزح|qaus e qazah|彩虹|इंद्रधनुष|قوس قزح
house|گھر|ghar|房子|घर|بيت
door|دروازہ|darwaza|门|दरवाज़ा|باب
bridge|پل|pul|桥|पुल|جسر
key|چابی|chaabi|钥匙|चाबी|مفتاح
clock|گھڑی|ghari|钟|घड़ी|ساعة
umbrella|چھتری|chhatri|雨伞|छाता|مظلة
glasses|عینک|ainak|眼镜|चश्मा|نظارة
shoe|جوتا|joota|鞋子|जूता|حذاء
hat|ٹوپی|topi|帽子|टोपी|قبعة
book|کتاب|kitaab|书|किताब|كتاب
pen|قلم|qalam|笔|कलम|قلم
chair|کرسی|kursi|椅子|कुर्सी|كرسي
bed|بستر|bistar|床|बिस्तर|سرير
scissors|قینچی|qainchi|剪刀|कैंची|مقص
car|گاڑی|gaari|汽车|गाड़ी|سيارة
bicycle|سائیکل|cycle|自行车|साइकिल|دراجة
train|ریل گاڑی|rail gaari|火车|रेलगाड़ी|قطار
aeroplane|ہوائی جہاز|hawai jahaz|飞机|हवाई जहाज़|طائرة
boat|کشتی|kashti|船|नाव|قارب
rocket|راکٹ|rocket|火箭|रॉकेट|صاروخ
phone|فون|phone|手机|फ़ोन|هاتف
computer|کمپیوٹر|computer|电脑|कंप्यूटर|حاسوب
camera|کیمرا|camera|相机|कैमरा|كاميرا
football|فٹ بال|football|足球|फुटबॉल|كرة القدم
cricket|کرکٹ|cricket|板球|क्रिकेट|كريكيت
kite|پتنگ|patang|风筝|पतंग|طائرة ورقية
apple|سیب|saib|苹果|सेब|تفاحة
banana|کیلا|kela|香蕉|केला|موز
mango|آم|aam|芒果|आम|مانجو
watermelon|تربوز|tarbooz|西瓜|तरबूज़|بطيخ
bread|روٹی|roti|面包|रोटी|خبز
egg|انڈا|anda|鸡蛋|अंडा|بيضة
tea|چائے|chai|茶|चाय|شاي
ice cream|آئس کریم|ice cream|冰淇淋|आइसक्रीम|مثلجات
cake|کیک|cake|蛋糕|केक|كعكة
noodles|نوڈلز|noodles|面条|नूडल्स|معكرونة
king|بادشاہ|badshah|国王|राजा|ملك
doctor|ڈاکٹر|doctor|医生|डॉक्टर|طبيب
teacher|استاد|ustad|老师|शिक्षक|معلم
ghost|بھوت|bhoot|鬼|भूत|شبح
heart|دل|dil|心|दिल|قلب
hand|ہاتھ|haath|手|हाथ|يد
eye|آنکھ|aankh|眼睛|आँख|عين
nose|ناک|naak|鼻子|नाक|أنف
sleep|نیند|neend|睡觉|नींद|نوم
dance|ناچ|naach|跳舞|नाच|رقص
swimming|تیراکی|tairaki|游泳|तैराकी|سباحة
wedding|شادی|shaadi|婚礼|शादी|زفاف`.split("\n").map(line => line.split("|"));
export const COUNT = WORDS.length;

/** In the player's language, or in English when the list does not have it. */
export const word = (i: number, lang: string): string => WORDS[i][Math.max(0, LANGS.indexOf(lang === "zh-TW" ? "zh" : lang))];
