// Words people mistype so often that they are fixed without any guessing.
// Each line: the right word, then the ways it gets typed.
const GROUPS = `
the|teh,hte,tje,thw,te,eth
and|adn,nad,anf,abd
that|taht,thta,htat,tath
this|thsi,tihs,htis
they|tehy,thye,tey
their|thier,theri,tehir
there|tehre,ther,theer
these|tehse,theese
with|wiht,wtih,whit,iwth
have|ahve,hvae,haev,hav
just|jsut,jstu,juts
what|waht,hwat,wat
when|wehn,hwen,whne
where|whre,wehre
which|whcih,wich,whihc
would|woudl,wuold,wold
could|coudl,cuold
should|shoudl,shuold
about|abuot,baout,abotu,aobut
because|becuase,becasue,beacuse,becuse,becouse,bcause,bcoz,becoz,becaus
friend|freind,frend,firend
friends|freinds,frends,firends
really|realy,relly,raelly
people|poeple,peopel,peple
know|konw,knwo,kno
like|liek,lkie
time|tiem,itme
from|fomr,frmo
your|yuor,yoru
you|yuo,oyu,yoiu
was|wsa
were|wrre,weer
today|todya,tody,tday
tomorrow|tommorow,tommorrow,tomorow,tomorro,tmrw,tommorw
yesterday|yesteday,yesturday,yestarday
tonight|tonite,tongiht
beautiful|beutiful,beatiful,beautifull,beautifl,beatuful
happy|hapy,happpy
feeling|feelign,feleing
something|somthing,somehting,soemthing
nothing|nothign,ntohing
everything|everthing,evrything,everyting
everyone|everyon,evryone
thought|thougth,thoght,thougt
through|thru
definitely|definately,definatly,definitly,definetly,definetely
receive|recieve,recive
received|recieved,recived
believe|beleive,belive,beleve
separate|seperate
until|untill,untl
again|agian,agin,agan
always|alwasy,allways,alwyas
probably|probaly,probly,prolly,propably
different|diffrent,differnt,diferent
finally|finaly,finnaly
favourite|favorit,favourit
actually|actualy,acutally,actully
together|togther,togeather,toghether
weird|wierd
which|whitch
whole|hwole
little|littel,litle
night|nigth,nihgt
right|rigth,rihgt
morning|mornign,moring,mornig
evening|evenign,evning
family|famliy,famly,familly
school|shcool,scool,schol
college|colege,collge
birthday|brithday,bithday,birtday
embarrassed|embarassed,embarased
necessary|neccessary,necesary,neccesary
occurred|occured
remember|rember,remeber,rememeber
restaurant|restaraunt,resturant,restraunt
surprise|suprise,surprize
truly|truely
writing|writting,writeing
grateful|greatful,gratefull
tired|tierd
excited|excitied
anxious|anxous,anxoius
experience|experiance,expirience
interesting|intresting,interseting
beginning|begining,beggining
business|buisness,bussiness
calendar|calender
success|sucess,succes
sincerely|sincerly
wednesday|wensday,wednsday,wedensday
february|febuary,feburary
a lot|alot
as well|aswell
at least|atleast
in front|infront
thank you|thankyou
going to|goingto
of course|ofcourse,offcourse
no one|noone
each other|eachother
`;

const APOSTROPHES = `
im:I'm|ive:I've|dont:don't|doesnt:doesn't|didnt:didn't|cant:can't|couldnt:couldn't|wouldnt:wouldn't
shouldnt:shouldn't|wont:won't|isnt:isn't|wasnt:wasn't|werent:weren't|arent:aren't|hasnt:hasn't|havent:haven't
hadnt:hadn't|aint:ain't|thats:that's|whats:what's|theres:there's|heres:here's|wheres:where's|hes:he's|shes:she's
youre:you're|youve:you've|youll:you'll|youd:you'd|theyre:they're|theyve:they've|theyll:they'll|theyd:they'd
weve:we've|itll:it'll|itd:it'd|couldve:could've|wouldve:would've|shouldve:should've|mustve:must've
oclock:o'clock|dosent:doesn't|doesent:doesn't|dint:didn't|didn:didn't|yall:y'all
`;

export const TYPOS = new Map();
for (const line of GROUPS.trim().split('\n')) {
  const [right, wrongs] = line.split('|');
  for (const w of wrongs.split(',')) TYPOS.set(w, right);
}
for (const pair of APOSTROPHES.trim().split(/[|\n]/)) {
  const [wrong, right] = pair.split(':');
  TYPOS.set(wrong, right);
}
TYPOS.set('i', 'I');

export const PROPER = new Set(
  ('monday tuesday wednesday thursday friday saturday sunday january february april june july august ' +
   'september october november december christmas halloween diwali ramadan eid english india pakistan bangladesh ' +
   'dhaka kolkata delhi london paris google whatsapp instagram youtube netflix').split(' '),
);
