/* Food log: turns a plain description ("2 Eier, 80 g Haferflocken, 1 Banane") into calories and macros.
   Foods come from a small table on this device (values per 100 g, rounded, from standard nutrition tables).
   Ready meals ("Lasagna") are taken apart into what is most likely inside: by Claude if a key is stored on this
   device (FOOD.ask), otherwise from typical recipes below. Those entries are marked as estimates.
   Anything unknown is reported back, nothing is guessed silently. */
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

  // ------------------------------------------------------------ ready meals: a typical recipe each, grams per serving
  // ingredient: kcal, protein, carbs, fat per 100 g as eaten
  const I = {
    "pasta": [158, 5.8, 31, 0.9], "pasta sheets": [150, 5.5, 30, 0.9], "rice": [130, 2.7, 28, 0.3], "sushi rice": [150, 2.7, 33, 0.4], "noodles": [140, 4.5, 28, 1], "potatoes": [77, 2, 17, 0.1],
    "mashed potato": [100, 2, 15, 3.5], "fries": [290, 3.4, 40, 13], "gnocchi": [150, 3.8, 32, 0.3], "spaetzle": [160, 6, 28, 2.5], "couscous": [112, 3.8, 23, 0.2],
    "pizza dough": [260, 8.5, 50, 2.5], "bun": [270, 9, 50, 4], "flatbread": [265, 9, 53, 1.5], "tortilla": [310, 8, 52, 7], "bread": [245, 8, 47, 2], "pastry": [380, 7, 40, 21], "dumpling dough": [220, 7, 45, 1],
    "beef mince": [240, 24, 0, 16], "beef": [200, 28, 0, 9], "chicken": [155, 30, 0, 3.5], "pork": [210, 26, 0, 11], "breaded cutlet": [240, 17, 15, 12], "beef patty": [240, 22, 0, 17], "doner meat": [215, 20, 3, 14],
    "sausage": [300, 13, 1, 27], "salami": [400, 22, 1, 34], "ham": [120, 20, 1, 4], "bacon": [400, 25, 1, 33], "tuna": [116, 26, 0, 1], "salmon": [200, 20, 0, 13], "breaded fish": [230, 14, 17, 12], "shrimp": [99, 24, 0.2, 0.3],
    "tofu": [145, 15, 2, 9], "falafel": [330, 13, 32, 17], "lentils": [116, 9, 20, 0.4], "kidney beans": [110, 7.5, 17, 0.5], "chickpeas": [150, 8, 22, 2.6], "egg": [143, 12.6, 0.7, 9.5],
    "tomato sauce": [50, 1.5, 7, 1.8], "béchamel": [120, 3.8, 9, 7.5], "cream sauce": [160, 2.5, 5, 14.5], "curry sauce": [110, 1.5, 6, 9], "tikka sauce": [120, 2.5, 7, 9], "gravy": [45, 1.5, 5, 2], "garlic sauce": [180, 2.5, 6, 16],
    "burger sauce": [380, 1, 10, 38], "pesto": [450, 5, 6, 45], "soy sauce": [60, 6, 8, 0], "teriyaki sauce": [120, 3, 26, 0.3], "peanut sauce": [300, 10, 15, 22], "curry ketchup": [110, 1.2, 25, 0.3], "dressing": [300, 1, 8, 30], "hummus": [240, 8, 14, 17],
    "cheese": [360, 25, 0, 28], "mozzarella": [250, 18, 1, 19], "parmesan": [420, 36, 0, 29], "feta": [265, 14, 4, 21], "vegetables": [30, 1.5, 5, 0.3], "spinach": [25, 2.9, 1.5, 0.4], "salad": [17, 1.2, 2.5, 0.2],
    "fried onions": [540, 7, 45, 37], "oil": [884, 0, 0, 100], "avocado": [160, 2, 9, 15], "broth": [8, 0.8, 0.5, 0.3]
  };
  // [names (regex, German + English), display name, { ingredient: grams }]. More specific dishes come first.
  const MEALS = [
    ["(?:gemüse|spinat|veggie|vegetarische|vegetable|spinach)[- ]?lasagn[ae]", "Vegetable lasagna", { "pasta sheets": 110, "vegetables": 130, "tomato sauce": 60, "béchamel": 70, "cheese": 30 }],
    ["lasagn[ae]", "Lasagna", { "pasta sheets": 110, "beef mince": 75, "tomato sauce": 115, "béchamel": 70, "cheese": 30 }],
    ["bolognese|bolo\\b", "Spaghetti bolognese", { "pasta": 220, "beef mince": 80, "tomato sauce": 140, "parmesan": 8 }],
    ["carbonara", "Spaghetti carbonara", { "pasta": 240, "bacon": 40, "cream sauce": 90, "egg": 20, "parmesan": 10 }],
    ["mac-n-cheese|käsemakkaroni", "Mac and cheese", { "pasta": 220, "béchamel": 100, "cheese": 50 }],
    ["(?:tortellini|ravioli|maultaschen)", "Filled pasta", { "pasta": 190, "beef mince": 40, "cheese": 25, "tomato sauce": 95 }],
    ["gnocchi", "Gnocchi with sauce", { "gnocchi": 230, "tomato sauce": 110, "mozzarella": 40 }],
    ["(?:nudelauflauf|pasta ?bake)", "Pasta bake", { "pasta": 200, "ham": 40, "cream sauce": 80, "vegetables": 40, "cheese": 40 }],
    ["(?:pasta|nudeln|spaghetti|penne) (?:al |alla )?pesto|pesto ?(?:pasta|nudeln)", "Pasta pesto", { "pasta": 260, "pesto": 45, "parmesan": 10 }],
    ["käsesp[äa]tzle|kaesespaetzle", "Käsespätzle", { "spaetzle": 260, "cheese": 70, "fried onions": 20 }],
    ["pizza (?:salami|pepperoni)|salamipizza|pepperoni pizza", "Salami pizza", { "pizza dough": 200, "tomato sauce": 60, "mozzarella": 70, "salami": 30 }],
    ["pizza (?:thunfisch|tonno|tuna)|thunfischpizza|tuna pizza", "Tuna pizza", { "pizza dough": 200, "tomato sauce": 60, "mozzarella": 65, "tuna": 50 }],
    ["pizza (?:prosciutto|schinken|ham|hawaii)|schinkenpizza", "Ham pizza", { "pizza dough": 200, "tomato sauce": 60, "mozzarella": 70, "ham": 40, "vegetables": 30 }],
    ["pizza", "Pizza", { "pizza dough": 200, "tomato sauce": 70, "mozzarella": 80 }],
    ["flammkuchen|tarte flamb[ée]e", "Flammkuchen", { "pizza dough": 150, "cream sauce": 70, "bacon": 40, "vegetables": 20 }],
    ["(?:butter chicken|tikka masala)", "Chicken tikka masala", { "rice": 180, "chicken": 100, "tikka sauce": 140 }],
    ["(?:gemüse|veggie|vegetable|kichererbsen|chickpea)[- ]?curry", "Vegetable curry", { "rice": 180, "vegetables": 110, "chickpeas": 50, "curry sauce": 120 }],
    ["currywurst", "Currywurst with fries", { "sausage": 150, "curry ketchup": 80, "fries": 150 }],
    ["curry(?! ?(?:ketchup|powder|pulver|sauce))", "Chicken curry", { "rice": 180, "chicken": 100, "curry sauce": 120, "vegetables": 40 }],
    ["chil+i(?: con carne| sin carne)?(?! ?(?:sauce|flakes|flocken|öl|oil))", "Chili con carne", { "beef mince": 90, "kidney beans": 90, "tomato sauce": 140, "vegetables": 50, "oil": 4 }],
    ["(?:gulasch|goulash)", "Goulash", { "beef": 130, "gravy": 150, "vegetables": 50, "potatoes": 150 }],
    ["rouladen?", "Beef roulade", { "beef": 140, "bacon": 15, "gravy": 100, "mashed potato": 180, "vegetables": 80 }],
    ["(?:cordon bleu|schnitzel)(?! ?(?:natur))", "Schnitzel with fries", { "breaded cutlet": 180, "fries": 150, "vegetables": 50 }],
    ["(?:shepherd'?s|cottage) pie", "Shepherd's pie", { "beef mince": 90, "mashed potato": 200, "gravy": 60, "vegetables": 50 }],
    ["frikadelle[n]?|köttbullar|meatballs?|königsberger klopse", "Meatballs with mash", { "beef mince": 120, "mashed potato": 200, "gravy": 80, "vegetables": 40 }],
    ["fish-n-chips|backfisch", "Fish and chips", { "breaded fish": 170, "fries": 180, "burger sauce": 20 }],
    ["fischstäbchen|fish ?fingers", "Fish fingers with mash", { "breaded fish": 150, "mashed potato": 180, "spinach": 80 }],
    ["schlemmerfilet", "Baked fish fillet", { "breaded fish": 90, "cream sauce": 30, "salmon": 60 }],
    ["(?:teriyaki)", "Teriyaki chicken with rice", { "rice": 200, "chicken": 120, "teriyaki sauce": 50, "vegetables": 80 }],
    ["pad ?thai", "Pad thai", { "noodles": 220, "shrimp": 60, "egg": 40, "peanut sauce": 45, "vegetables": 60, "oil": 8 }],
    ["(?:bami|nasi) ?goreng|(?:chinesische|gebratene|asia)[- ]?(?:nudeln|noodles)|bratnudeln|(?:fried|asian?|chinese) noodles|chow mein", "Fried noodles with chicken", { "noodles": 230, "chicken": 70, "vegetables": 80, "egg": 20, "soy sauce": 15, "oil": 12 }],
    ["(?:fried|gebratener|egg) (?:rice|reis)", "Fried rice", { "rice": 250, "egg": 50, "vegetables": 60, "soy sauce": 12, "oil": 12 }],
    ["(?:ramen|instant ?nudeln|instant noodles|pho\\b)", "Ramen", { "noodles": 200, "broth": 300, "pork": 50, "egg": 50, "vegetables": 40, "oil": 8 }],
    ["(?:gyoza|dumplings?|dim ?sum|teigtaschen)", "Dumplings", { "dumpling dough": 90, "pork": 60, "vegetables": 40, "oil": 6 }],
    ["(?:frühlingsrollen?|spring rolls?)", "Spring rolls", { "pastry": 80, "vegetables": 70, "chicken": 20 }],
    ["sushi", "Sushi", { "sushi rice": 170, "salmon": 50, "vegetables": 15, "avocado": 15 }],
    ["poke(?: ?bowl)?", "Poke bowl", { "rice": 180, "salmon": 90, "vegetables": 100, "avocado": 40, "soy sauce": 15, "dressing": 15 }],
    ["burrito(?: ?bowl)?", "Burrito", { "tortilla": 80, "rice": 90, "beef mince": 80, "kidney beans": 60, "vegetables": 50, "cheese": 25 }],
    ["(?:tacos?|fajitas?|enchiladas?|quesadillas?)", "Tacos", { "tortilla": 90, "chicken": 100, "vegetables": 60, "cheese": 30, "garlic sauce": 25 }],
    ["(?:döner|doner|kebab|dürüm|yufka)", "Döner", { "flatbread": 150, "doner meat": 120, "salad": 90, "garlic sauce": 45 }],
    ["falafel", "Falafel wrap", { "flatbread": 130, "falafel": 110, "salad": 80, "hummus": 30 }],
    ["cheese ?burger", "Cheeseburger", { "bun": 75, "beef patty": 110, "cheese": 20, "salad": 25, "burger sauce": 15 }],
    ["burger(?! ?(?:bun|brötchen|sauce|patty|patties))", "Burger", { "bun": 75, "beef patty": 110, "salad": 25, "burger sauce": 15 }],
    ["hot ?dogs?", "Hot dog", { "bun": 60, "sausage": 60, "curry ketchup": 20, "fried onions": 8 }],
    ["(?:caesar salad|caesarsalat)", "Caesar salad", { "salad": 150, "chicken": 100, "dressing": 40, "parmesan": 15, "bread": 25 }],
    ["(?:risotto)", "Risotto", { "rice": 230, "vegetables": 60, "parmesan": 20, "oil": 10 }],
    ["paella", "Paella", { "rice": 230, "shrimp": 60, "chicken": 60, "vegetables": 60, "oil": 10 }],
    ["(?:moussaka)", "Moussaka", { "beef mince": 85, "vegetables": 130, "potatoes": 70, "béchamel": 80, "cheese": 20, "oil": 8 }],
    ["(?:kartoffelgratin|potato gratin|kartoffelauflauf)", "Potato gratin", { "potatoes": 230, "cream sauce": 90, "cheese": 35 }],
    ["(?:linseneintopf|linsensuppe|lentil (?:soup|stew)|dal\\b|dhal)", "Lentil stew", { "lentils": 200, "vegetables": 100, "sausage": 30, "broth": 100 }],
    ["(?:quiche)", "Quiche", { "pastry": 80, "egg": 60, "cream sauce": 50, "bacon": 20, "vegetables": 30, "cheese": 20 }]
  ].map(([n, name, mix]) => ({ rx: new RegExp(n, "i"), name, mix, por: Object.values(mix).reduce((a, b) => a + b, 0), piece: null }));
  const r1 = (x) => Math.round(x * 10) / 10;
  /** a part list with grams -> one entry whose totals are the sum of its parts */
  function sumMeal(text, name, parts, est) {
    const t = { text, food: name, g: 0, kcal: 0, p: 0, c: 0, f: 0 };
    for (const x of parts) for (const k of ["g", "kcal", "p", "c", "f"]) t[k] += x[k];
    for (const k of ["g", "kcal", "p", "c", "f"]) t[k] = Math.round(t[k]);
    return Object.assign(t, { parts, est });
  }
  function mealItem(text, m, grams) {
    const k = grams / m.por;
    return sumMeal(text, m.name, Object.keys(m.mix).map((n) => { const g = Math.round(m.mix[n] * k), v = I[n]; return { n, g, kcal: Math.round(v[0] * g / 100), p: r1(v[1] * g / 100), c: r1(v[2] * g / 100), f: r1(v[3] * g / 100) }; }), "recipe");
  }
  /** change the grams of one ingredient; 0 takes it out */
  function setPart(item, i, g) {
    const parts = item.parts.map((x, k) => { if (k !== i) return x; const q = x.g ? g / x.g : 0; return { n: x.n, g, kcal: Math.round(x.kcal * q), p: r1(x.p * q), c: r1(x.c * q), f: r1(x.f * q) }; }).filter((x) => x.g > 0);
    return sumMeal(item.text, item.food, parts, item.est);
  }

  function parsePart(raw) {
    let t = raw.trim().toLowerCase().replace(/^(und|and|mit|with)\s+/, "");
    if (!t) return null;
    let qty = null, m;
    if ((m = t.match(/^(\d+(?:[.,]\d+)?)\s*(?:\/\s*(\d+))?\s*(?:x\s*)?/))) {
      qty = parseFloat(m[1].replace(",", ".")); if (m[2]) qty = qty / +m[2]; t = t.slice(m[0].length);
    } else if ((m = t.match(/^(\S+)\s+/)) && WORDNUM[m[1]] != null) { qty = WORDNUM[m[1]]; t = t.slice(m[0].length); }
    if (qty == null && (m = t.match(/\s+(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gramm|grams?|ml|l)$/))) { qty = parseFloat(m[1].replace(",", ".")); t = m[2] + " " + t.slice(0, m.index); } // "Lasagna 400 g"
    let unitFn = null;
    for (const [rx, fn] of UNITS) { const u = t.match(rx); if (u) { unitFn = fn; t = t.slice(u[0].length).trim().replace(/^(von|of)\s+/, ""); break; } }
    const meal = MEALS.find((m) => m.rx.test(t)), food = meal || T.find((f) => f.rx.test(" " + t));
    if (!food) return { miss: raw.trim() };
    let grams;
    if (unitFn) grams = (qty == null ? 1 : qty) * unitFn(food);
    else if (qty != null && qty >= 20 && !food.piece) grams = qty; // "200 reis" = 200 g
    else if (qty != null) grams = qty * (food.piece || food.por);
    else grams = food.por;
    if (meal) return { item: mealItem(raw.trim(), meal, grams) };
    const k = grams / 100;
    return { item: { text: raw.trim(), food: food.name, g: Math.round(grams), kcal: Math.round(food.kcal * k), p: Math.round(food.p * k), c: Math.round(food.c * k), f: Math.round(food.f * k) } };
  }
  function parse(text) {
    const parts = String(text || "").replace(/fish\s*(?:and|&|'?n'?)\s*chips/gi, "fish-n-chips").replace(/mac(?:aroni)?\s*(?:and|&|'?n'?)\s*cheese/gi, "mac-n-cheese").split(/\s*(?:,|;|\n|\+|\bund\b|\band\b|\bmit\b|\bwith\b|&)\s*/i).filter((x) => x && x.trim());
    const items = [], miss = [];
    for (const p of parts) { const r = parsePart(p); if (!r) continue; if (r.item) items.push(r.item); else miss.push(r.miss); }
    return { items, miss };
  }

  // ------------------------------------------------------------ Claude works out what was most likely inside
  // The key stays on this device and is only sent to api.anthropic.com, together with the text you typed.
  const KEY = "coach.claudeKey", num = { type: "number" };
  const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  const SCHEMA = obj({ items: { type: "array", items: obj({ name: { type: "string" }, ready_meal: { type: "boolean" },
    ingredients: { type: "array", items: obj({ name: { type: "string" }, grams: num, kcal: num, protein_g: num, carbs_g: num, fat_g: num }) } }) } });
  const SYSTEM = "You break down food log entries for an athlete's nutrition diary. The entry is a short note in German or English. "
    + "Return one item per food or dish. For a dish or ready meal, list the ingredients most likely inside with grams as eaten; if a brand is named, use that product's usual recipe and pack size. "
    + "If no amount is given, assume one normal serving (for a packaged ready meal: one pack for one person). For a plain food, return a single ingredient. "
    + "kcal, protein, carbs and fat are for the grams you list, not per 100 g. Names in English, short, lower case for ingredients. If the text is not food, return no items.";
  const hasKey = () => !!localStorage.getItem(KEY);
  async function ask(text) {
    const ctl = new AbortController(), stop = setTimeout(() => ctl.abort(), 60000);
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", credentials: "omit", referrerPolicy: "no-referrer", signal: ctl.signal,
        headers: { "Content-Type": "application/json", "x-api-key": localStorage.getItem(KEY) || "", "anthropic-version": "2026-10-21", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify({ model: "claude-opus-5-6", max_tokens: 16000, system: SYSTEM, output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } }, messages: [{ role: "user", content: String(text).slice(0, 600) }] }) });
      if (!r.ok) { const e = new Error("claude " + r.status); e.status = r.status; throw e; }
      const j = await r.json();
      if (j.stop_reason !== "end_turn") throw new Error("claude stopped: " + j.stop_reason);
      const out = JSON.parse((j.content || []).filter((b) => b.type === "text").map((b) => b.text).join(""));
      const ok = (v, max) => typeof v === "number" && isFinite(v) && v >= 0 && v <= max;
      const items = [];
      for (const it of out.items || []) {
        const parts = (it.ingredients || []).filter((x) => x && x.name && ok(x.grams, 3000) && x.grams > 0 && ok(x.kcal, 9000) && ok(x.protein_g, 500) && ok(x.carbs_g, 1500) && ok(x.fat_g, 1000))
          .map((x) => ({ n: String(x.name).slice(0, 40), g: Math.round(x.grams), kcal: Math.round(x.kcal), p: r1(x.protein_g), c: r1(x.carbs_g), f: r1(x.fat_g) })).filter((x) => x.g > 0);
        if (!parts.length) continue;
        const m = sumMeal(String(text), String(it.name || parts[0].n).slice(0, 60), parts, "ai");
        if (!it.ready_meal && parts.length === 1) delete m.parts;
        items.push(m);
      }
      return items;
    } finally { clearTimeout(stop); }
  }
  window.FOOD = { parse, ask, hasKey, setPart, KEY };
})();
