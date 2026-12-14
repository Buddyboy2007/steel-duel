// Historical and geographic facts for the countries offered in Character Creator.
export const COUNTRY_FACTS = {
  US: 'Yellowstone became the first U.S. national park in 1872.',
  GB: 'The London Underground opened its first line in 1863.',
  CA: 'The maple leaf flag was first raised in 1965.',
  IE: 'Newgrange was built around 3200 BCE, before the Great Pyramid of Giza.',
  FR: 'The Eiffel Tower was built for the 1889 World’s Fair.',
  IT: 'Pompeii was buried by the eruption of Mount Vesuvius in 79 CE.',
  BE: 'The Atomium was built for the 1958 Brussels World’s Fair.',
  NG: 'The ancient Kingdom of Benin produced finely detailed cast metal plaques.',
  PE: 'Machu Picchu was built by the Inca in the 15th century.',
  MX: 'The Aztec capital Tenochtitlan stood on islands in Lake Texcoco.',
  DE: 'Johannes Gutenberg printed his famous Bible in Mainz in the 1450s.',
  NL: 'Dutch windmills historically helped drain land and grind grain.',
  AT: 'Wolfgang Amadeus Mozart was born in Salzburg in 1756.',
  HU: 'Budapest was formed in 1873 by uniting Buda, Óbuda, and Pest.',
  EE: 'Tallinn’s medieval old town is a UNESCO World Heritage Site.',
  LT: 'Vilnius was first mentioned in written sources in 1323.',
  UA: 'The melody behind “Carol of the Bells” comes from the Ukrainian song “Shchedryk.”',
  PL: 'Astronomer Nicolaus Copernicus was born in Toruń in 1473.',
  ID: 'The 1883 eruption of Krakatoa was heard thousands of kilometers away.',
  JP: 'Japan’s first Shinkansen line opened in 1964.',
  CN: 'The Terracotta Army was discovered near Xi’an in 1974.',
};

const capitals = `AF:Kabul|AL:Tirana|DZ:Algiers|AD:Andorra la Vella|AO:Luanda|AG:Saint John's|AR:Buenos Aires|AM:Yerevan|AU:Canberra|AT:Vienna|AZ:Baku
BS:Nassau|BH:Manama|BD:Dhaka|BB:Bridgetown|BY:Minsk|BE:Brussels|BZ:Belmopan|BJ:Porto-Novo|BT:Thimphu|BO:Sucre|BA:Sarajevo|BW:Gaborone|BR:Brasília|BN:Bandar Seri Begawan|BG:Sofia|BF:Ouagadougou|BI:Gitega
CV:Praia|KH:Phnom Penh|CM:Yaoundé|CA:Ottawa|CF:Bangui|TD:N'Djamena|CL:Santiago|CN:Beijing|CO:Bogotá|KM:Moroni|CD:Kinshasa|CG:Brazzaville|CR:San José|CI:Yamoussoukro|HR:Zagreb|CU:Havana|CY:Nicosia|CZ:Prague
DK:Copenhagen|DJ:Djibouti|DM:Roseau|DO:Santo Domingo|EC:Quito|EG:Cairo|SV:San Salvador|GQ:Ciudad de la Paz|ER:Asmara|EE:Tallinn|SZ:Mbabane and Lobamba|ET:Addis Ababa|FJ:Suva|FI:Helsinki|FR:Paris
GA:Libreville|GM:Banjul|GE:Tbilisi|DE:Berlin|GH:Accra|GR:Athens|GD:Saint George's|GT:Guatemala City|GN:Conakry|GW:Bissau|GY:Georgetown|HT:Port-au-Prince|HN:Tegucigalpa|HU:Budapest
IS:Reykjavík|IN:New Delhi|ID:Jakarta|IR:Tehran|IQ:Baghdad|IE:Dublin|IL:Jerusalem|IT:Rome|JM:Kingston|JP:Tokyo|JO:Amman
KZ:Astana|KE:Nairobi|KI:South Tarawa|XK:Pristina|KW:Kuwait City|KG:Bishkek|LA:Vientiane|LV:Riga|LB:Beirut|LS:Maseru|LR:Monrovia|LY:Tripoli|LI:Vaduz|LT:Vilnius|LU:Luxembourg
MG:Antananarivo|MW:Lilongwe|MY:Kuala Lumpur|MV:Malé|ML:Bamako|MT:Valletta|MH:Majuro|MR:Nouakchott|MU:Port Louis|MX:Mexico City|FM:Palikir|MD:Chișinău|MC:Monaco|MN:Ulaanbaatar|ME:Podgorica|MA:Rabat|MZ:Maputo|MM:Naypyidaw
NA:Windhoek|NR:Yaren district, the seat of government|NP:Kathmandu|NL:Amsterdam|NZ:Wellington|NI:Managua|NE:Niamey|NG:Abuja|KP:Pyongyang|MK:Skopje|NO:Oslo|OM:Muscat
PK:Islamabad|PW:Ngerulmud|PS:Ramallah, the administrative center|PA:Panama City|PG:Port Moresby|PY:Asunción|PE:Lima|PH:Manila|PL:Warsaw|PT:Lisbon|QA:Doha|RO:Bucharest|RU:Moscow|RW:Kigali
KN:Basseterre|LC:Castries|VC:Kingstown|WS:Apia|SM:San Marino|ST:São Tomé|SA:Riyadh|SN:Dakar|RS:Belgrade|SC:Victoria|SL:Freetown|SG:Singapore|SK:Bratislava|SI:Ljubljana|SB:Honiara|SO:Mogadishu|ZA:Pretoria, Cape Town, and Bloemfontein|KR:Seoul|SS:Juba|ES:Madrid|LK:Sri Jayawardenepura Kotte|SD:Khartoum|SR:Paramaribo|SE:Stockholm|CH:Bern, the federal city|SY:Damascus
TW:Taipei|TJ:Dushanbe|TZ:Dodoma|TH:Bangkok|TL:Dili|TG:Lomé|TO:Nukuʻalofa|TT:Port of Spain|TN:Tunis|TR:Ankara|TM:Ashgabat|TV:Funafuti
UG:Kampala|UA:Kyiv|AE:Abu Dhabi|GB:London|US:Washington, D.C.|UY:Montevideo|UZ:Tashkent|VU:Port Vila|VA:Vatican City|VE:Caracas|VN:Hanoi|YE:Sana’a|ZM:Lusaka|ZW:Harare`;

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const names = { PS: 'Palestine', TW: 'Taiwan', XK: 'Kosovo', VA: 'Vatican City', CD: 'Democratic Republic of the Congo', CG: 'Republic of the Congo', CV: 'Cabo Verde', TR: 'Türkiye' };
const factOverrides = {
  IL: 'The Dead Sea shoreline is among the lowest exposed places on Earth.',
  PS: 'Jericho is among the oldest continuously inhabited cities in the world.',
  NR: 'Nauru has no officially designated capital. Government offices are in Yaren district.',
  ZA: 'South Africa has three capitals, each serving a different branch of government.',
};
export const COUNTRIES = Object.fromEntries(capitals.split(/[|\n]/).map(row => {
  const [code, capital] = row.split(':');
  const name = names[code] ?? regionNames.of(code);
  const fact = COUNTRY_FACTS[code] ?? factOverrides[code] ?? `Capital or seat of government: ${capital}.`;
  return [code, { name, fact }];
}).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'en')));
