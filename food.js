/* Food log: turns a plain description ("2 Eier, 80 g Haferflocken, 1 Banane") into calories and macros.
   Runs offline on this device from a small table of common foods (values per 100 g, rounded, from standard
   nutrition tables). Anything it doesn't know is reported back, nothing is guessed silently. */
(function () {
  "use strict";
  // [names (regex, German + English), kcal, protein, carbs, fat per 100 g, grams per piece/slice, grams per default portion]
  // English display names for the German first aliases
  const EN = { haferflocken: "oats", "müsli": "muesli", vollkornbrot: "wholegrain bread", "brötchen": "bread roll", brezel: "pretzel", brot: "bread", reiswaffel: "rice cake", reis: "rice", nudeln: "pasta", kartoffeln: "potatoes", pommes: "fries", "süßkartoffel": "sweet potato", "döner": "doner kebab", eier: "eggs", "hähnchen": "chicken", rind: "beef", hackfleisch: "minced meat", schwein: "pork", lachs: "salmon", thunfisch: "tuna", fisch: "fish", garnelen: "prawns", schinken: "ham", wurst: "sausage", linsen: "lentils", kichererbsen: "chickpeas", bohnen: "beans", magerquark: "quark", "griechischer joghurt": "greek yogurt", joghurt: "yogurt", "hüttenkäse": "cottage cheese", "frischkäse": "cream cheese", "käse": "cheese", hafermilch: "oat milk", milch: "milk", "olivenöl": "olive oil", erdnussbutter: "peanut butter", "nüsse": "nuts", honig: "honey", marmelade: "jam", zucker: "sugar", bananen: "bananas", "äpfel": "apples", orangen: "oranges", beeren: "berries", trauben: "grapes", datteln: "dates", rosinen: "raisins", salat: "salad / veg", proteinpulver: "protein powder", proteinriegel: "protein bar", "müsliriegel": "cereal bar", iso: "sports drink", schokolade: "chocolate", kuchen: "cake", kekse: "biscuits", eis: "ice cream", saft: "juice", bier: "beer", wein: "wine", kaffee: "coffee", suppe: "soup", pfannkuchen: "pancakes" };
  const T = [
    ["haferflocken|oats|porridge|oatmeal", 370, 13.5, 59, 7, null, 60],
    ["müsli|muesli|granola", 380, 9, 62, 9, null, 60],
    ["cornflakes", 375, 7, 84, 1, null, 40],
    ["vollkornbrot|vollkorn ?brot|wholegrain bread", 220, 8, 38, 2, 45, 90],
    ["toast(?:brot)?|white bread", 265, 8, 48, 3.5, 25, 50],
    ["brötchen|semmel|roll\\b|bun", 270, 9, 53, 2, 60, 60],
    ["brezel|breze|pretzel", 300, 8, 60, 2, 90, 90],
    ["bagel", 260, 10, 50, 1.6, 95, 95],
    ["brot|bread", 245, 8, 47, 2, 45, 90],
    ["croissant", 410, 8, 45, 21, 60, 60],
    ["reiswaffel|rice ?cake", 385, 8, 80, 3, 8, 16],
    ["reis|rice", 130, 2.7, 28, 0.3, null, 250],
    ["nudeln|pasta|spaghetti|penne|fusilli", 158, 5.8, 31, 0.9, null, 250],
    ["kartoffeln?|potato(?:es)?", 77, 2, 17, 0.1, 150, 300],
    ["pommes|fries", 310, 3.4, 41, 15, null, 150],
    ["süßkartoffel|sweet potato", 86, 1.6, 20, 0.1, 200, 250],
    ["couscous", 112, 3.8, 23, 0.2, null, 200],
    ["quinoa", 120, 4.4, 21, 1.9, null, 200],
    ["wraps?|tortilla", 310, 8, 52, 7, 60, 60],
    ["pizza", 266, 11, 33, 10, null, 350],
    ["döner|doner|kebab", 215, 12, 20, 10, null, 400],
    ["burger", 250, 13, 24, 11, 220, 220],
    ["eier|eiern|eggs?|\\bei\\b", 143, 12.6, 0.7, 9.5, 60, 120],
    ["hähnchen(?:brust)?|hühnchen|chicken(?: breast)?|pute|turkey", 120, 23, 0, 2, null, 150],
    ["rind(?:fleisch)?|steak|beef", 200, 26, 0, 10, null, 180],
    ["hackfleisch|hack|mince|ground beef", 250, 18, 0, 20, null, 125],
    ["schwein(?:efleisch)?|pork|schnitzel", 200, 24, 0, 11, null, 180],
    ["lachs|salmon", 200, 20, 0, 13, null, 125],
    ["thunfisch|tuna", 116, 26, 0, 1, null, 130],
    ["fisch|fish|kabeljau|cod", 90, 19, 0, 1, null, 150],
    ["garnelen|shrimps?|prawns?", 99, 24, 0.2, 0.3, null, 120],
    ["schinken|ham", 120, 20, 1, 4, 20, 40],
    ["salami", 400, 22, 1, 34, 8, 40],
    ["wurst|würstchen|sausage|bratwurst", 300, 13, 1, 27, 100, 100],
    ["tofu", 145, 15, 2, 9, null, 150],
    ["linsen|lentils", 116, 9, 20, 0.4, null, 200],
    ["kichererbsen|chickpeas|hummus", 170, 8, 20, 7, null, 100],
    ["bohnen|beans", 110, 7.5, 17, 0.5, null, 150],
    ["magerquark|quark|skyr", 68, 12, 4, 0.3, null, 250],
    ["griechischer joghurt|greek yog(?:h)?urt", 97, 9, 4, 5, null, 150],
    ["joghurt|jog(?:h)?urt|yog(?:h)?urt", 61, 3.5, 4.7, 3.3, null, 150],
    ["hüttenkäse|körniger frischkäse|cottage cheese", 98, 11, 3, 4.3, null, 200],
    ["frischkäse|cream cheese", 250, 6, 4, 24, null, 30],
    ["mozzarella", 250, 18, 1, 19, 125, 125],
    ["parmesan", 420, 36, 0, 29, null, 15],
    ["käse|cheese|gouda|emmentaler", 360, 25, 0, 28, 25, 30],
    ["hafermilch|oat milk", 46, 1, 6.7, 1.5, null, 250],
    ["milch|milk", 64, 3.4, 4.8, 3.5, null, 250],
    ["butter", 740, 0.7, 0.6, 82, 10, 10],
    ["olivenöl|öl|oil", 884, 0, 0, 100, null, 10],
    ["erdnussbutter|peanut butter", 600, 25, 15, 50, null, 20],
    ["nüsse|nuts|mandeln|almonds|walnüsse|cashews?", 600, 20, 10, 52, null, 30],
    ["honig|honey", 304, 0.3, 82, 0, null, 20],
    ["marmelade|konfitüre|jam", 250, 0.4, 60, 0.1, null, 20],
    ["nutella", 540, 6, 57, 31, null, 20],
    ["zucker|sugar", 400, 0, 100, 0, null, 10],
    ["bananen?|bananas?", 89, 1.1, 23, 0.3, 120, 120],
    ["äpfel|apfel|apples?", 52, 0.3, 14, 0.2, 180, 180],
    ["orangen?|oranges?|mandarinen?", 47, 0.9, 12, 0.1, 150, 150],
    ["beeren|berries|heidelbeeren|blueberries|erdbeeren|strawberries|himbeeren", 45, 0.8, 10, 0.3, null, 125],
    ["trauben|grapes", 69, 0.7, 18, 0.2, null, 150],
    ["datteln|dates", 280, 2.5, 75, 0.4, 8, 40],
    ["rosinen|raisins|trockenobst|dried fruit", 300, 3, 79, 0.5, null, 40],
    ["avocado", 160, 2, 9, 15, 150, 150],
    ["salat|salad|gurke|cucumber|tomaten?|tomato(?:es)?|paprika|pepper|brokkoli|broccoli|gemüse|vegetables?|spinat|spinach|karotten?|möhren?|carrots?|zucchini", 25, 1.5, 4, 0.3, null, 200],
    ["proteinpulver|protein ?shake|whey|eiweißshake|shake", 380, 78, 6, 5, null, 30],
    ["proteinriegel|protein ?bar", 360, 33, 35, 10, 60, 60],
    ["müsliriegel|riegel|energy ?bar|bar\\b", 400, 6, 65, 13, 40, 40],
    ["gel|energy ?gel", 270, 0, 68, 0, 40, 40],
    ["iso|sportgetränk|drink ?mix|elektrolyt(?:e)?(?: ?mix)?", 30, 0, 7.5, 0, null, 500],
    ["schokolade|chocolate", 540, 7, 55, 32, null, 25],
    ["kuchen|cake", 350, 5, 45, 17, 100, 100],
    ["kekse?|cookies?|biscuits?", 480, 6, 66, 21, 10, 30],
    ["chips|crisps", 540, 6, 52, 34, null, 50],
    ["eis\\b|ice ?cream", 210, 3.5, 24, 11, null, 100],
    ["saft|juice|orangensaft", 45, 0.7, 10, 0.2, null, 250],
    ["cola|limo|soda|softdrink", 42, 0, 10.6, 0, null, 330],
    ["bier|beer", 43, 0.5, 3.6, 0, null, 500],
    ["wein|wine", 85, 0.1, 2.6, 0, null, 150],
    ["kaffee|coffee|espresso|tee|tea|wasser|water", 2, 0.1, 0, 0, null, 250],
    ["latte|cappuccino|milchkaffee", 40, 2.2, 3.4, 2, null, 250],
    ["suppe|soup", 50, 2.5, 6, 1.7, null, 350],
    ["sushi", 145, 6, 26, 2, 30, 240],
    ["pfannkuchen|pancakes?", 225, 6.5, 28, 10, 60, 120]
  ].map(([n, kcal, p, c, f, piece, por]) => ({ rx: new RegExp("(?:^|[^a-zäöüß])(?:" + n + ")", "i"), name: ((x) => EN[x] || x)(n.split("|")[0].replace(/\(\?:[^)]*\)\??|\\b|\?/g, "")), kcal, p, c, f, piece, por }));

  // units: grams per unit; "piece" and "portion" depend on the food
  const UNITS = [
    [/^(kg|kilo)\b/i, () => 1000], [/^(g|gr|gramm|grams?)\b/i, () => 1], [/^(ml)\b/i, () => 1], [/^(l|liter|litre)\b/i, () => 1000],
    [/^(el|essl[öo]ffel|tbsp)\b/i, () => 15], [/^(tl|teel[öo]ffel|tsp)\b/i, () => 5],
    [/^(tassen?|cups?)\b/i, () => 240], [/^(gl[äa]s(er)?|glass(es)?)\b/i, () => 250], [/^(becher)\b/i, () => 200], [/^(schalen?|schüsseln?|bowls?)\b/i, () => 300],
    [/^(handvoll|handful)\b/i, () => 30], [/^(dosen?|cans?)\b/i, () => 330], [/^(flaschen?|bottles?)\b/i, () => 500], [/^(scoops?|messl[öo]ffel)\b/i, () => 30],
    [/^(portionen?|portions?|teller|plates?|servings?)\b/i, (f) => f.por],
    [/^(scheiben?|slices?|stücke?|stück|stk|pieces?|pcs)\b/i, (f) => f.piece || f.por]
  ];
  const WORDNUM = { ein: 1, eine: 1, einen: 1, einem: 1, a: 1, an: 1, one: 1, zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, fünf: 5, five: 5, halbe: 0.5, halber: 0.5, halbes: 0.5, half: 0.5, "½": 0.5 };

  function parsePart(raw) {
    let t = raw.trim().toLowerCase().replace(/^(und|and|mit|with)\s+/, "");
    if (!t) return null;
    let qty = null, m;
    if ((m = t.match(/^(\d+(?:[.,]\d+)?)\s*(?:\/\s*(\d+))?\s*(?:x\s*)?/))) {
      qty = parseFloat(m[1].replace(",", ".")); if (m[2]) qty = qty / +m[2]; t = t.slice(m[0].length);
    } else if ((m = t.match(/^(\S+)\s+/)) && WORDNUM[m[1]] != null) { qty = WORDNUM[m[1]]; t = t.slice(m[0].length); }
    let unitFn = null;
    for (const [rx, fn] of UNITS) { const u = t.match(rx); if (u) { unitFn = fn; t = t.slice(u[0].length).trim().replace(/^(von|of)\s+/, ""); break; } }
    const food = T.find((f) => f.rx.test(" " + t));
    if (!food) return { miss: raw.trim() };
    let grams;
    if (unitFn) grams = (qty == null ? 1 : qty) * unitFn(food);
    else if (qty != null && qty >= 20 && !food.piece) grams = qty; // "200 reis" = 200 g
    else if (qty != null) grams = qty * (food.piece || food.por);
    else grams = food.por;
    const k = grams / 100;
    return { item: { text: raw.trim(), food: food.name, g: Math.round(grams), kcal: Math.round(food.kcal * k), p: Math.round(food.p * k), c: Math.round(food.c * k), f: Math.round(food.f * k) } };
  }
  function parse(text) {
    const parts = String(text || "").split(/\s*(?:,|;|\n|\+|\bund\b|\band\b|\bmit\b|\bwith\b|&)\s*/i).filter((x) => x && x.trim());
    const items = [], miss = [];
    for (const p of parts) { const r = parsePart(p); if (!r) continue; if (r.item) items.push(r.item); else miss.push(r.miss); }
    return { items, miss };
  }
  window.FOOD = { parse };
})();
