'use strict';
window.MCSubjects=(()=>{
 const clean=s=>String(s??'').trim();
 const norm=s=>clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const dict=new Map();
 function add(universe,lines){
  for(const line of lines.trim().split('\n')){
   const [name,...aliases]=line.trim().split('|');
   for(const v of [name,...aliases])dict.set(norm(v),{character:name,universe});
  }
 }
 add('Marvel',`Los 4 Fantásticos|los cuatro fantasticos|4 fantasticos|cuatro fantasticos|fantastic four|the fantastic four|ultimate fantastic four|4f
Spider-Man|excelsior peter parker spiderman|biblioteca marvel marvel team up spiderman|spiderman marvel team up|spiderman|el hombre arana|el asombroso spider man|el espectacular spider man|peter parker spiderman|peter parker spider man|ultimate spiderman|ultimate spider man|el asombroso spiderman
Lobezno|wolverine|el salvaje lobezno
Punisher|the punisher|el castigador|castigador
Iron Man|el invencible iron man
Capitán América|captain america
X-Men|patrulla x|la patrulla x|la nueva patrulla x|la imposible patrulla x|la extraordinaria patrulla x|new x men|profesor xavier y los x men|x men la era de apocalipsis|x treme x men|astonishing x men|ultimate x men|classic x men|imposible patrulla x
X-Factor|factor x
X-Force
X-Man
Cable
Generación X
Daredevil|dan defensor
Los Vengadores|vengadores|avengers|the avengers|los nuevos vengadores|los poderosos vengadores|poderosos vengadores|imposibles vengadores|vengadores secretos
Jóvenes Vengadores
Hulk|el increible hulk|la masa|increible hulk
Thor|el poderoso thor
Elektra
Caballero Luna|moon knight
Motorista Fantasma|el motorista fantasma|ghost rider
Doctor Extraño|dr extrano|doctor strange
Pantera Negra|black panther
Masacre|deadpool
Estela Plateada|silver surfer
Dientes de Sable
Veneno|venom
La Visión
Viuda Negra|la viuda negra
Capitana Marvel
Namor
Excalibur
Nuevos Mutantes|los nuevos mutantes
Alpha Flight
Los Exiliados
New Warriors|los nuevos guerreros
Thunderbolts
Guardianes de la Galaxia|los guardianes de la galaxia
Deathlok
Ka-Zar
Maverick
Hulka
Ojo de Halcón
Mística`);
 add('DC',`Batman|batman la sombra del murcielago|leyendas de batman|las leyendas de batman|all star batman|batman eterno|batman presenta|batman novaro|batman epucol
Superman|las aventuras de superman|superman el hombre de acero|el hombre de acero|all star superman
Batman y Superman|batman superman|superman batman|superman y batman
Batman y los Outsiders
Batman y Robin
Flash|flash renacimiento|the flash|el flash
Green Lantern|linterna verde
Green Lantern Corps|hal jordan y los green lantern corps renacimiento|hal jordan y los green lantern corps
Green Arrow|flecha verde
Liga de la Justicia|la liga de la justicia|jla|jla 2|justice league|liga de la justicia internacional|liga de la justicia de europa|liga de la justicia de america
Sociedad de la Justicia|jsa
Los Nuevos Titanes|nuevos titanes|teen titans
Wonder Woman|mujer maravilla|la mujer maravilla
Aquaman
Question|the question
Vigilante
Animal Man
Nightwing
Batgirl
Robin
Supergirl
Legión de Superhéroes|legion de super heroes
Catwoman
Joker|el joker
Harley Quinn
La Cosa del Pantano|swamp thing
Lobo
Shazam`);
 add('Conan','Conan|conan el barbaro nueva edicion|conan el cimmerio|conan el barbaro|conan rey|conan la leyenda|la espada salvaje de conan|el reino salvaje de conan|conan los comics de prensa');
 add('Star Wars','Star Wars');
 add('Image','Spawn|curse of the spawn|spawn the dark age\nThe Savage Dragon|savage dragon\nThe Maxx');
 add('WildStorm','Gen 13|gen13|gen 13 bootleg\nWildC.A.T.s|wildcats\nThe Authority\nPlanetary\nBacklash\nDeathblow|deathblow ii\nDV8');
 add('Top Cow','Witchblade\nThe Darkness');
 add('','Mortadelo y Filemón|mortadelo y filemon\nAstérix|asterix el galo\nLucky Luke\nJudge Dredd\nHellboy\nRed Sonja\nKull|kull el conquistador\nNext Men\nAstro City\nThe Spirit\nXIII');
 const ff=/^(?:(?:biblioteca marvel excelsior|invasion secreta) )?(?:(?:los )?(?:4|cuatro) fantasticos|(?:the |ultimate )?fantastic four)(?: |$)/;
 function lookup(header){
  const k=norm(header).replace(/^(?:marvel knights|mk|biblioteca marvel excelsior|clasicos dc) /,'').replace(/ vol(?:umen)? (?:[ivxl]+|[0-9]+)(?: |$).*/,'').replace(/ es$/,'');
  if(ff.test(k))return dict.get('los 4 fantasticos');
  if(dict.has(k))return dict.get(k);
  if(/^(?:injustice gods among us|universo dc|clasicos dc|dc premiere|crisis en tierras infinitas|armageddon 2001|el reloj del juicio final|green lantern green arrow presenta|trinidad batman|batman wonder woman superman trinidad)( |$)/.test(k))return {universe:'DC'};
  if(/^(?:novelas graficas marvel|aventuras marvel|new x men academia x|marvel heroes|clasicos marvel|100 marvel|superheroes marvel|what if|marvel two in one|la era de apocalipsis|lobezno y la patrulla x)( |$)/.test(k))return {universe:'Marvel'};
  for(const [stem,name] of [['spiderman el hombre arana','spiderman'],['spiderman coleccionable','spiderman'],['spider man las historias jamas contadas','spiderman'],['spiderman john romita','spiderman'],['spiderman todd mcfarlane','spiderman'],['batman tierra de nadie','batman'],['batman detective comics','batman'],['batman renacimiento','batman'],['batman el senor de la noche','batman'],['all star batman renacimiento','batman'],['batman y superman coleccion','batman superman'],['batman superman el archivo','batman superman'],['superman el reinado','superman'],['superman el hombre de acero','superman'],['superman libro comic','superman'],['patrulla x los anos','x men'],['punisher diario','punisher'],['punisher war journal','punisher'],['daredevil coleccionable','daredevil'],['la espada salvaje de conan','conan'],['star wars','star wars'],['motorista fantasma y blaze','motorista fantasma']]){
   if(k===stem||k.startsWith(stem+' '))return dict.get(name);
  }
  return {};
 }
 function label(value){return dict.get(norm(value))?.character||clean(value)}
 function enrich(x){
  const h=lookup(clean(x.catalogHeader)||x.series);
  const c=clean(x.character),u=clean(x.universe),byName=dict.get(norm(c));
  const patch={};
  if(!c&&h.character&&(!u||!h.universe||norm(u)===norm(h.universe)))patch.character=h.character;
  if(!u){
   const next=c?byName?.universe:h.universe;
   if(next&&(!h.universe||next===h.universe))patch.universe=next;
  }
  return Object.keys(patch).length?{...x,...patch}:x;
 }
 function edition(x){
  const title=norm(x.catalogHeader||x.series),vol=norm(x.volume);
  if(['forum','comics forum'].includes(norm(x.publisher))&&['','1983'].includes(clean(x.startYear))&&
   ((title==='los 4 fantasticos'&&/^(?:1|i)$/.test(vol))||(/^los 4 fantasticos vol (?:1|i)$/.test(title)&&['','1','i'].includes(vol))))
   return {...x,publisher:'Fórum',catalogHeader:'Los 4 Fantásticos',series:'Los 4 Fantásticos',volume:'1',startYear:'1983'};
  return x;
 }
 return {lookup,label,enrich,edition};
})();
