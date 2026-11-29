/** Version 1: approximate home-style shopping baselines, four adult servings.
 * Dry weights before soaking; water omitted; salt/spice quantities are adjustable.
 * Regional variants differ. These are shopping estimates, not culinary standards.
 */
export const RECIPE_VERSION = 1;
export type IngredientUnit = 'g' | 'ml' | 'pc';
export type Ingredient = { id: string; name: string; aliases: string[]; quantity: number; unit: IngredientUnit; optional: boolean };
export type Recipe = { id: string; name: string; hindiName: string; aliases: string[]; baseServings: number; ingredients: Ingredient[] };
const names: Record<string, string> = {
  poha: 'Poha|पोहा|flattened rice', chickpeas: 'Chickpeas|छोले|chhole|chole|kabuli chana',
  rajma: 'Rajma|राजमा|kidney beans', rice: 'Rice|चावल|chawal', basmati: 'Basmati rice|बासमती चावल',
  atta: 'Wheat flour|आटा|atta', maida: 'Maida|मैदा|all purpose flour', besan: 'Besan|बेसन|gram flour',
  semolina: 'Semolina|सूजी|suji|rava', urad: 'Urad dal|उड़द दाल', wholeUrad: 'Whole urad|साबुत उड़द|sabut urad',
  toor: 'Toor dal|अरहर दाल|arhar dal|तूर दाल', moong: 'Moong dal|मूंग दाल', masoor: 'Masoor dal|मसूर दाल',
  chanaDal: 'Chana dal|चना दाल', paneer: 'Paneer|पनीर', potato: 'Potato|आलू|aloo',
  onion: 'Onion|प्याज|प्याज़|pyaz', tomato: 'Tomato|टमाटर|tamatar', peas: 'Green peas|मटर|matar',
  carrot: 'Carrot|गाजर|gajar', cauliflower: 'Cauliflower|फूलगोभी|phool gobi', capsicum: 'Capsicum|शिमला मिर्च',
  spinach: 'Spinach|पालक|palak', okra: 'Okra|भिंडी|bhindi', brinjal: 'Brinjal|बैंगन|baingan',
  cabbage: 'Cabbage|पत्तागोभी', beans: 'Green beans|फ्रेंच बीन्स', cucumber: 'Cucumber|खीरा|kheera',
  yogurt: 'Curd|दही|dahi|yogurt', milk: 'Milk|दूध|doodh', cream: 'Fresh cream|फ्रेश क्रीम',
  butter: 'Butter|मक्खन|makhan', ghee: 'Ghee|घी', oil: 'Cooking oil|खाद्य तेल|sunflower oil|groundnut oil|refined oil',
  salt: 'Salt|नमक|namak', sugar: 'Sugar|चीनी|shakkar', jaggery: 'Jaggery|गुड़|gur',
  turmeric: 'Turmeric powder|हल्दी|haldi', chili: 'Red chilli powder|लाल मिर्च पाउडर|chilli powder',
  cumin: 'Cumin seeds|जीरा|jeera', mustard: 'Mustard seeds|राई|rai', coriander: 'Coriander powder|धनिया पाउडर',
  garam: 'Garam masala|गरम मसाला', choleMasala: 'Chole masala|छोले मसाला|chhole masala',
  pavMasala: 'Pav bhaji masala|पाव भाजी मसाला', sambarPowder: 'Sambar powder|सांभर मसाला',
  ginger: 'Ginger|अदरक|adrak', garlic: 'Garlic|लहसुन|lahsun', greenChili: 'Green chilli|हरी मिर्च',
  lemon: 'Lemon|नींबू|nimbu', leaves: 'Coriander leaves|हरा धनिया|fresh coriander',
  curryLeaves: 'Curry leaves|कड़ी पत्ता|curry patta', mint: 'Mint leaves|पुदीना|pudina',
  peanuts: 'Peanuts|मूंगफली|mungfali', cashews: 'Cashews|काजू|kaju', raisins: 'Raisins|किशमिश|kishmish',
  coconut: 'Grated coconut|नारियल|coconut', tamarind: 'Tamarind|इमली|imli',
  cardamom: 'Cardamom|इलायची|elaichi', cinnamon: 'Cinnamon|दालचीनी', cloves: 'Cloves|लौंग',
  pav: 'Pav bread|पाव|pav', bread: 'Bread|ब्रेड', vermicelli: 'Vermicelli|सेवई|seviyan',
  sabudana: 'Sabudana|साबूदाना|sago', lemonJuice: 'Lemon juice|नींबू रस',
  eno: 'Fruit salt|फ्रूट साल्ट|eno', bakingSoda: 'Baking soda|बेकिंग सोडा',
  kasuri: 'Kasuri methi|कसूरी मेथी', methi: 'Fenugreek leaves|मेथी|methi leaves',
};
// Compact authoring format: canonical ID:amount[:unit][:optional].
function ingredients(spec: string): Ingredient[] {
  return spec.split(' ').map(entry => {
    const [id, amount, unit = 'g', optional] = entry.split(':');
    if (!names[id]) throw new Error(`Unknown ingredient ${id}`);
    const [name, ...aliases] = names[id].split('|');
    return { id, name, aliases, quantity: Number(amount), unit: unit as IngredientUnit, optional: optional === '?' };
  });
}
const rows: [string, string, string, string, string][] = [
  ['poha','Poha','पोहा','pohe|kanda poha','poha:300 onion:100 potato:150 peanuts:40 oil:30:ml mustard:3 turmeric:2 salt:6 lemon:1:pc curryLeaves:3:g:? leaves:10:g:?'],
  ['chhole','Chhole','छोले','chole|choley|chana masala','chickpeas:300 onion:200 tomato:250 oil:40:ml ginger:15 garlic:15 choleMasala:15 salt:6'],
  ['chhole-bhature','Chhole Bhature','छोले भटूरे','chole bhature|chola bhatura','chickpeas:300 onion:200 tomato:250 choleMasala:15 maida:400 yogurt:100 oil:150:ml salt:8 bakingSoda:2'],
  ['rajma','Rajma','राजमा','rajma masala|rajmah','rajma:300 onion:200 tomato:250 ginger:15 garlic:15 oil:40:ml cumin:3 turmeric:2 chili:3 garam:4 salt:6'],
  ['dal-tadka','Dal Tadka','दाल तड़का','dal tadka|daal tadka','toor:250 onion:100 tomato:150 ghee:30 cumin:4 garlic:15 turmeric:2 chili:3 salt:6'],
  ['dal-makhani','Dal Makhani','दाल मखनी','daal makhani','wholeUrad:250 rajma:50 tomato:250 butter:50 cream:80:ml ginger:15 garlic:15 garam:4 salt:6'],
  ['pav-bhaji','Pav Bhaji','पाव भाजी','pao bhaji|pavbhaji','potato:400 cauliflower:200 peas:100 capsicum:100 onion:150 tomato:300 butter:60 pavMasala:20 pav:8:pc salt:6 lemon:1:pc'],
  ['paneer-butter-masala','Paneer Butter Masala','पनीर बटर मसाला','paneer makhani|panir butter masala','paneer:400 tomato:400 onion:150 cashews:40 butter:40 cream:80:ml ginger:15 garlic:15 garam:4 chili:3 salt:6 kasuri:2:g:?'],
  ['shahi-paneer','Shahi Paneer','शाही पनीर','sahi paneer','paneer:400 onion:200 cashews:60 yogurt:100 cream:80:ml ghee:30 cardamom:1 garam:3 salt:6'],
  ['palak-paneer','Palak Paneer','पालक पनीर','palak panir','spinach:600 paneer:300 onion:150 tomato:150 garlic:15 ginger:10 oil:30:ml cumin:3 salt:6 cream:40:ml:?'],
  ['aloo-paratha','Aloo Paratha','आलू पराठा','alu paratha','atta:400 potato:500 greenChili:10 cumin:3 garam:3 salt:8 ghee:50 leaves:15:g:?'],
  ['veg-biryani','Veg Biryani','वेज बिरयानी','vegetable biryani|veg biriyani','basmati:400 carrot:100 beans:100 peas:100 potato:150 onion:250 yogurt:150 oil:50:ml mint:20 ginger:20 garlic:20 garam:8 salt:8'],
  ['pulao','Pulao','पुलाव','pulav|vegetable pulao|veg pulao','basmati:350 peas:150 carrot:100 beans:100 onion:150 ghee:30 cumin:4 cinnamon:2 cloves:1 salt:6'],
  ['khichdi','Khichdi','खिचड़ी','khichadi|khichri','rice:200 moong:150 ghee:30 cumin:3 turmeric:2 salt:6'],
  ['dosa','Dosa','डोसा','dosai|plain dosa','rice:300 urad:100 oil:40:ml salt:6'],
  ['idli','Idli','इडली','idly','rice:300 urad:100 salt:6 oil:10:ml'],
  ['sambar','Sambar','सांभर','sambhar','toor:200 carrot:100 brinjal:100 tomato:150 onion:100 tamarind:20 sambarPowder:20 mustard:3 curryLeaves:3 oil:25:ml salt:6'],
  ['upma','Upma','उपमा','rava upma','semolina:300 onion:150 greenChili:10 mustard:3 urad:15 curryLeaves:3 oil:35:ml salt:6'],
  ['samosa','Samosa','समोसा','samosas','maida:300 potato:500 peas:100 cumin:4 garam:5 chili:3 oil:150:ml salt:8'],
  ['pakora','Pakora','पकोड़ा','pakoda|bhajiya|onion pakora','besan:250 onion:350 greenChili:10 chili:3 turmeric:2 oil:150:ml salt:6'],
  ['aloo-gobi','Aloo Gobi','आलू गोभी','alu gobi','potato:400 cauliflower:500 onion:150 tomato:150 oil:35:ml cumin:3 turmeric:2 coriander:5 salt:6'],
  ['bhindi-masala','Bhindi Masala','भिंडी मसाला','bhendi masala','okra:600 onion:200 tomato:150 oil:40:ml cumin:3 turmeric:2 coriander:5 chili:3 salt:6'],
  ['baingan-bharta','Baingan Bharta','बैंगन भरता','baigan bharta','brinjal:700 onion:200 tomato:250 garlic:20 oil:35:ml cumin:3 chili:3 salt:6'],
  ['matar-paneer','Matar Paneer','मटर पनीर','mutter paneer','paneer:300 peas:200 onion:150 tomato:250 oil:30:ml ginger:15 garlic:15 garam:4 salt:6'],
  ['kadai-paneer','Kadai Paneer','कड़ाही पनीर','kadhai paneer|karahi paneer','paneer:400 capsicum:200 onion:200 tomato:300 oil:35:ml coriander:8 cumin:4 chili:4 garam:4 salt:6'],
  ['jeera-rice','Jeera Rice','जीरा राइस','cumin rice|jeera chawal','basmati:350 cumin:8 ghee:30 salt:6'],
  ['lemon-rice','Lemon Rice','लेमन राइस','nimbu rice','rice:350 lemon:2:pc peanuts:50 mustard:4 curryLeaves:3 turmeric:2 oil:30:ml salt:6'],
  ['curd-rice','Curd Rice','दही चावल','dahi chawal','rice:250 yogurt:500 milk:100:ml mustard:3 curryLeaves:3 ginger:10 oil:15:ml salt:6'],
  ['tomato-rice','Tomato Rice','टमाटर राइस','tamatar rice','rice:350 tomato:400 onion:150 oil:30:ml mustard:3 chili:3 turmeric:2 salt:6'],
  ['masala-dosa','Masala Dosa','मसाला डोसा','masala dosai','rice:300 urad:100 potato:500 onion:200 mustard:4 curryLeaves:3 turmeric:2 oil:50:ml salt:8'],
  ['uttapam','Uttapam','उत्तपम','uthappam|uttappam','rice:250 urad:100 onion:200 tomato:150 capsicum:100 greenChili:10 oil:40:ml salt:6'],
  ['medu-vada','Medu Vada','मेदु वड़ा','medu wada','urad:300 onion:100 ginger:15 greenChili:10 curryLeaves:3 oil:150:ml salt:6'],
  ['dhokla','Dhokla','ढोकला','khaman|khaman dhokla','besan:250 yogurt:100 sugar:25 lemon:1:pc eno:5 mustard:3 oil:30:ml salt:6'],
  ['thepla','Thepla','थेपला','methi thepla','atta:300 besan:75 methi:150 yogurt:100 oil:40:ml turmeric:2 chili:3 salt:6'],
  ['dal-dhokli','Dal Dhokli','दाल ढोकली','daal dhokli','toor:200 atta:200 peanuts:30 tomato:150 jaggery:20 tamarind:15 ghee:25 cumin:3 turmeric:2 salt:6'],
  ['kadhi-pakora','Kadhi Pakora','कढ़ी पकोड़ा','kadhi pakoda|punjabi kadhi','yogurt:500 besan:200 onion:200 turmeric:3 chili:3 cumin:4 oil:100:ml salt:8'],
  ['chana-dal','Chana Dal','चना दाल','chane ki dal','chanaDal:300 onion:150 tomato:200 ginger:15 garlic:15 cumin:4 turmeric:2 oil:30:ml salt:6'],
  ['masoor-dal','Masoor Dal','मसूर दाल','masur dal','masoor:300 onion:150 tomato:200 garlic:15 cumin:4 turmeric:2 oil:30:ml salt:6'],
  ['sabudana-khichdi','Sabudana Khichdi','साबूदाना खिचड़ी','sago khichdi','sabudana:300 potato:250 peanuts:100 cumin:4 greenChili:10 ghee:30 salt:6 lemon:1:pc'],
  ['misal-pav','Misal Pav','मिसल पाव','misal','moong:300 onion:200 tomato:200 ginger:15 garlic:15 garam:8 chili:5 oil:40:ml pav:8:pc salt:6'],
  ['vada-pav','Vada Pav','वड़ा पाव','wada pav','potato:500 besan:200 garlic:20 greenChili:15 mustard:3 turmeric:3 oil:150:ml pav:8:pc salt:6'],
  ['puri-bhaji','Puri Bhaji','पूरी भाजी','poori bhaji','atta:400 potato:600 onion:150 mustard:4 turmeric:3 greenChili:10 oil:180:ml salt:8'],
  ['veg-korma','Veg Korma','वेज कोरमा','vegetable kurma|veg kurma','carrot:150 potato:200 beans:100 peas:100 cauliflower:200 onion:150 coconut:80 cashews:30 yogurt:100 oil:30:ml garam:5 salt:6'],
  ['coconut-chutney','Coconut Chutney','नारियल चटनी','nariyal chutney','coconut:200 chanaDal:30 greenChili:10 ginger:10 mustard:3 curryLeaves:3 oil:15:ml salt:4'],
  ['raita','Raita','रायता','cucumber raita|kheera raita','yogurt:500 cucumber:250 cumin:3 salt:4 leaves:10:g:?'],
  ['kheer','Kheer','खीर','rice kheer|chawal ki kheer','rice:80 milk:1000:ml sugar:100 cardamom:1 cashews:20:g:? raisins:20:g:?'],
  ['gajar-halwa','Gajar Halwa','गाजर हलवा','gajar ka halwa|carrot halwa','carrot:700 milk:500:ml sugar:120 ghee:50 cardamom:1 cashews:25:g:?'],
  ['suji-halwa','Suji Halwa','सूजी हलवा','sooji halwa|sheera','semolina:200 sugar:180 ghee:100 cardamom:1 cashews:25:g:? raisins:20:g:?'],
  ['seviyan','Seviyan','सेवई','sewai|vermicelli kheer','vermicelli:150 milk:1000:ml sugar:100 ghee:20 cardamom:1 cashews:25:g:?'],
  ['bread-pakora','Bread Pakora','ब्रेड पकोड़ा','bread pakoda','bread:8:pc potato:300 besan:200 greenChili:10 chili:3 oil:150:ml salt:6'],
];
export const recipes: Recipe[] = rows.map(([id, name, hindiName, aliases, spec]) => ({
  id, name, hindiName, aliases: aliases.split('|'), baseServings: 4, ingredients: ingredients(spec),
}));
