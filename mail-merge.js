(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SatisMailMerge = api;
})(typeof window === "undefined" ? null : window, function () {
  "use strict";
  const PAGE = {width: 595.32, height: 841.92};
  const correspondenceFields = ["correspondenceStreet", "correspondenceHouse", "correspondenceFlat", "correspondencePostal", "correspondenceCity", "correspondencePostOffice", "correspondenceMunicipality", "correspondenceCounty", "correspondenceProvince"];
  const uppercaseFields = ["certificateNumber", "orderNumber", "orderNumber2", "bankName", "correspondenceHouse", "correspondenceFlat"];
  const orderNumberFields = ["orderNumber", "orderNumber2"];
  const incapacityOptions = [
    ["total-dependent", "Osoby całkowicie niezdolne do pracy i niezdolne do samodzielnej egzystencji", 501],
    ["farm-allowance", "Osoby długotrwale niezdolne do pracy w gospodarstwie rolnym, którym przysługuje zasiłek pielęgnacyjny", 528.6],
    ["total", "Osoby całkowicie niezdolne do pracy", 556.2],
    ["partial", "Osoby częściowo niezdolne do pracy", 570],
    ["farm", "Osoby stale lub długotrwale niezdolne do pracy w gospodarstwie rolnym", 583.8],
    ["none", "Nie dotyczy", 611.4]
  ];
  const disabilityTypes = [
    ["01-U", "Niepełnosprawność intelektualna", 65],
    ["02-P", "Choroby psychiczne", 78.8],
    ["03-L", "Zaburzenia głosu, mowy i choroby słuchu", 92.6],
    ["04-O", "Narząd wzroku", 134],
    ["05-R", "Narząd ruchu", 175.3],
    ["06-E", "Epilepsja", 230.5],
    ["07-S", "Choroby układu oddechowego i krążenia", 244.3],
    ["08-T", "Choroby układu pokarmowego", 258.1],
    ["09-M", "Choroby układu moczowo-płciowego", 271.9],
    ["10-N", "Choroby neurologiczne", 285.7],
    ["11-I", "Inne", 299.5],
    ["12-C", "Całościowe zaburzenia rozwojowe", 313.3]
  ];
  const normalize = value => String(value || "").normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/giu, "l").trim().replace(/\s+/gu, " ").toLowerCase();
  const submissionChecks = [
    ["referralValid", "Skierowanie jest ważne"],
    ["referralCallDone", "Wykonano telefon do pacjenta w dniu rejestracji (w sprawie skierowania)"],
    ["hearingTestCurrent", "Badanie słuchu jest aktualne"],
    ["nfzOrderAvailable", "Zlecenie NFZ jest dostępne"],
    ["certificatePrinted", "Orzeczenie jest wydrukowane"]
  ];
  function patientPhoneHref(value) {
    const digits=String(value||"").replace(/\D/gu,"");
    if(!/^(?:(?:48|0048))?\d{9}$/u.test(digits))return "";
    return `tel:+48${digits.slice(-9)}`;
  }
  function selectedDisabilities(data){
    const values=Array.isArray(data.disabilityTypes)?data.disabilityTypes:data.disabilityType?[data.disabilityType]:[];
    return disabilityTypes.map(([code])=>code).filter(code=>values.includes(code));
  }
  function disabilitySelectionWarning(data){
    const count=selectedDisabilities(data).length;
    if(count>1&&data.combinedDisability==="no" || data.combinedDisability==="yes"&&data.disabilityCauseCount&&count!==Number(data.disabilityCauseCount))
      return "Sprawdź dane z orzeczeniem: zaznaczone rodzaje i liczba przyczyn mogą być niespójne.";
    return "";
  }
  const personal = ["gender", "localityType", "invalidityGroup", "incapacity", "personRole", "firstName", "middleName", "surname", "pesel", "birthDate", "province", "county", "municipality", "city", "street", "house", "flat", "postal", "postOffice", "phone", "email", "degree", "disabilityType", "certificateNumber", "certificateValidity", "certificateUntil", "subject", "orderNumber", "subject2", "orderNumber2", "itemCount", "cost", "nfz", "requested", "monthlyIncome", "householdSize", "careHome", "householdType", "paymentMode", "bankOwner", "bankName", "bankAccount", ...correspondenceFields];
  function incapacityIssues(data, required = false) {
    return (required || data.incapacity) && !incapacityOptions.some(([key]) => key === data.incapacity)
      ? [{field:"incapacity",text:"Wybierz opcję w polu Niezdolność zgodnie z orzeczeniem albo wybierz „Nie dotyczy”."}] : [];
  }
  function shortChoices(options){
    const choices=(options||[]).filter(([value])=>value!=="");
    return choices.length>=2&&choices.length<=4?choices:null;
  }
  function disabilityIssues(data,full=false){
    const errors=[];
    if(data.disabilityType&&!disabilityTypes.some(([code])=>code===data.disabilityType))errors.push({field:"disabilityType",text:"Wybierz rodzaj niepełnosprawności zgodny z orzeczeniem."});
    if(Object.hasOwn(data,"disabilityTypes")&&(!Array.isArray(data.disabilityTypes)||data.disabilityTypes.length>12||data.disabilityTypes.some(code=>!disabilityTypes.some(([valid])=>valid===code))||new Set(data.disabilityTypes).size!==data.disabilityTypes.length))errors.push({field:"disabilityType",text:"Sprawdź wybrane rodzaje niepełnosprawności."});
    if(data.combinedDisability&&!["yes","no"].includes(data.combinedDisability))errors.push({field:"combinedDisability",text:"Wybierz Tak lub Nie przy niepełnosprawności sprzężonej."});
    if(data.disabilityCauseCount&&!["2","3"].includes(data.disabilityCauseCount))errors.push({field:"disabilityCauseCount",text:"Wybierz liczbę przyczyn: 2 lub 3."});
    if(full&&data.combinedDisability==="yes"&&!data.disabilityCauseCount)errors.push({field:"disabilityCauseCount",text:"Podaj liczbę przyczyn niepełnosprawności sprzężonej zgodnie z orzeczeniem."});
    return errors;
  }
  function bankDigits(value){return String(value||"").replace(/\s/gu,"").toLocaleUpperCase("pl-PL").replace(/^PL/u,"");}
  function validBankAccount(value){
    const digits=bankDigits(value);
    return /^\d{26}$/u.test(digits)&&!/^0+$/u.test(digits)&&BigInt(`${digits.slice(2)}2521${digits.slice(0,2)}`)%97n===1n;
  }
  function formatBankAccount(value){
    const digits=bankDigits(value);
    return /^\d{0,26}$/u.test(digits)?[digits.slice(0,2),...(digits.slice(2).match(/.{1,4}/gu)||[])].filter(Boolean).join(" "):String(value||"").trim().toLocaleUpperCase("pl-PL");
  }
  function parseMoney(value) {
    const text = String(value ?? "").replace(/[\s\u00a0\u202f]/gu, "").replace(/zł$/iu, "").replace(",", ".");
    if (!/^\d+(?:\.\d{1,2})?$/u.test(text)) return null;
    const cents = Math.round(Number(text) * 100);
    return Number.isSafeInteger(cents) ? cents : null;
  }
  function money(value) {return (value / 100).toLocaleString("pl-PL", {minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always"});}
  function amounts(data) {
    const cost = parseMoney(data.cost), nfz = parseMoney(data.nfz), requested = parseMoney(data.requested);
    return {cost, nfz, requested, own: cost !== null && nfz !== null ? cost - nfz : null,
      remaining: cost !== null && nfz !== null && requested !== null ? cost - nfz - requested : null};
  }
  function certificateExpiry(data, today) {
    if(data.certificateValidity!=="periodic")return null;
    const day=value=>{
      const text=String(value||"").trim(),iso=text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/u),display=text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/u);
      if(!iso&&!display)return null;
      const [year,month,date]=iso?iso.slice(1).map(Number):[display[3].length===2?2000+Number(display[3]):Number(display[3]),Number(display[2]),Number(display[1])];
      if(year<1900||year>9999)return null;
      const time=Date.UTC(year,month-1,date),check=new Date(time);
      return check.getUTCFullYear()===year&&check.getUTCMonth()===month-1&&check.getUTCDate()===date?time/86400000:null;
    };
    const until=day(data.certificateUntil),now=day(today);
    if(until===null||now===null)return null;
    const days=until-now;
    if(days<0)return {level:"expired",days,text:`Termin ważności orzeczenia minął (${data.certificateUntil}). Sprawdź aktualne orzeczenie.`};
    if(days===0)return {level:"soon",days,text:"Ważność orzeczenia kończy się dzisiaj. Sprawdź aktualne orzeczenie."};
    const current=new Date(now*86400000),year=current.getUTCFullYear(),month=current.getUTCMonth()+6;
    const lastDay=new Date(Date.UTC(year,month+1,0)).getUTCDate();
    const horizon=Date.UTC(year,month,Math.min(current.getUTCDate(),lastDay))/86400000;
    if(until<=horizon)return {level:"soon",days,text:`Ważność orzeczenia kończy się za ${days} ${days===1?"dzień":"dni"} (${data.certificateUntil}). Sprawdź aktualne orzeczenie.`};
    return null;
  }
  function splitName(value) {
    const words = String(value || "").trim().split(/\s+/u).filter(Boolean);
    return {firstName: words[0] || "", middleName: words.length > 2 ? words.slice(1, -1).join(" ") : "", surname: words.length > 1 ? words.at(-1) : ""};
  }
  function geographyIndex(data) {
    const names = new Map();
    const places=data.countyScope?data.places.filter(place=>place[1].startsWith(data.countyScope)):data.places;
    places.forEach(place => {const key = normalize(place[0]);if (!names.has(key)) names.set(key, []);names.get(key).push(place);});
    return {data, names, byId:new Map(places.map(place=>[place[2],place]))};
  }
  function geographyMatches(index, city) {
    return (index?.names.get(normalize(city)) || []).map(place => {
      const unit = index.data.units[place[1]];
      return {id: place[2], city: place[0], municipality: unit[0], county: unit[1], province: unit[2], kind: place[3] === "miasto" || ["1","4","8","9"].includes(place[1].slice(-1)) ? "miasto" : ["2","5"].includes(place[1].slice(-1)) ? "wieś" : ""};
    });
  }
  function geographyPostalMatches(index, code){
    const entry=index?.data.postalCodes?.[code];if(!entry)return [];
    return entry.places.flatMap(id=>{
      const place=index.byId.get(id);if(!place)return [];
      return geographyMatches(index,place[0]).filter(match=>match.id===id).map(match=>({...match,postOffice:entry.postOffice}));
    });
  }
  function sharedGeography(matches){
    const shared={};if(!matches.length)return shared;
    for(const key of ["municipality","county","province","kind","postOffice"]){
      const value=matches[0][key];if(value && matches.every(item=>normalize(item[key])===normalize(value)))shared[key]=value;
    }
    return shared;
  }
  function correspondenceIssues(data, full = false) {
    if (data.sameAddress !== false) return [];
    const errors = [];
    if (full) for (const [field, label] of [["correspondenceStreet","ulicę (lub Nie dotyczy)"],["correspondenceHouse","nr domu"],["correspondencePostal","kod pocztowy"],["correspondenceCity","miejscowość"],["correspondencePostOffice","pocztę"],["correspondenceMunicipality","gminę"],["correspondenceCounty","powiat"],["correspondenceProvince","województwo"]]) {
      if (!String(data[field] || "").trim()) errors.push({field, text:`Adres korespondencyjny: uzupełnij ${label}.`});
    }
    if (data.correspondencePostal && !/^\d{2}-\d{3}$/u.test(data.correspondencePostal)) errors.push({field:"correspondencePostal",text:"Adres korespondencyjny: kod pocztowy powinien mieć format 00-000."});
    return errors;
  }
  function validate(data, validPesel, requireIncapacity = true) {
    const errors = [...correspondenceIssues(data, true),...disabilityIssues(data,true),...nfzOrderNumberIssues(data),...incapacityIssues(data,requireIncapacity)];
    for (const [key, label] of [["monthlyIncome", "Średni miesięczny dochód netto na osobę"], ["householdSize", "Liczba osób w gospodarstwie"], ["firstName", "Imię"], ["surname", "Nazwisko"], ["birthDate", "Data urodzenia"], ["gender", "Płeć"], ["localityType", "Rodzaj miejscowości"], ["invalidityGroup", "Grupa inwalidzka"], ["street", "Ulica (lub Nie dotyczy)"], ["postOffice", "Poczta"], ["certificateNumber", "Nr orzeczenia"], ["certificateValidity", "Ważność orzeczenia"], ["city", "Miejscowość"], ["house", "Nr domu"], ["province", "Województwo"], ["county", "Powiat"], ["municipality", "Gmina"], ["degree", "Stopień niepełnosprawności"], ["subject", "Przedmiot wniosku"], ["orderNumber", "Numer zlecenia"]]) {
      if (!String(data[key] || "").trim()) errors.push({field: key, text: `Uzupełnij: ${label}.`});
    }
    if (!validPesel(data.pesel)) errors.push({field: "pesel", text: "Wpisz poprawny PESEL (11 cyfr i prawidłowa suma kontrolna)."});
    if (!/^\d{2}-\d{3}$/u.test(data.postal || "")) errors.push({field: "postal", text: "Kod pocztowy powinien mieć format 00-000."});
    const phone = String(data.phone || "").replace(/\D/gu, "");
    if (!/^(?:(?:48|0048))?\d{9}$/u.test(phone)) errors.push({field: "phone", text: "Wpisz prawidłowy numer telefonu."});
    if (data.certificateValidity === "periodic" && !data.certificateUntil) errors.push({field: "certificateUntil", text: "Podaj datę ważności orzeczenia."});
    const sums = amounts(data);
    for (const key of ["cost", "nfz", "requested"]) if (sums[key] === null) errors.push({field: key, text: "Uzupełnij prawidłowe kwoty zakupu i dofinansowania."});
    if (sums.nfz !== null && sums.nfz <= 0) errors.push({field: "nfz", text: "Ten wzór wymaga dofinansowania NFZ większego od 0."});
    if (sums.own !== null && sums.own < 0) errors.push({field: "nfz", text: "Dofinansowanie NFZ nie może przekraczać kosztu zakupu."});
    if (sums.remaining !== null && sums.remaining < 0) errors.push({field: "requested", text: "NFZ i wnioskowane dofinansowanie nie mogą przekraczać kosztu zakupu."});
    if (parseMoney(data.monthlyIncome) === null) errors.push({field:"monthlyIncome",text:"Podaj średni miesięczny dochód netto na osobę; brak dochodu wpisz jako 0."});
    if (!/^[1-9]\d?$/u.test(data.householdSize || "")) errors.push({field:"householdSize",text:"Podaj liczbę osób w gospodarstwie: liczba całkowita od 1 do 99."});
    if (!["male","female"].includes(data.gender)) errors.push({field:"gender",text:"Wybierz płeć albo wpisz poprawny PESEL."});
    if (!["city","village"].includes(data.localityType)) errors.push({field:"localityType",text:"Wybierz miasto lub wieś."});
    if (!["I","II","III","none"].includes(data.invalidityGroup)) errors.push({field:"invalidityGroup",text:"Wybierz grupę inwalidzką albo Nie dotyczy."});
    if(applicationItems(data).length===2)for(const [field,label]of [["subject2","Przedmiot 2"],["orderNumber2","Numer zlecenia 2"]])if(!String(data[field]||"").trim())errors.push({field,text:`Uzupełnij: ${label}.`});
    if(!["yes","no","unknown"].includes(data.careHome))errors.push({field:"careHome",text:"Zaznacz, czy osoba przebywa w DPS, albo wybierz Brak informacji."});
    if(!["individual","shared"].includes(data.householdType))errors.push({field:"householdType",text:"Wybierz gospodarstwo indywidualne albo wspólne."});
    if(!["transfer","cash","contractor"].includes(data.paymentMode))errors.push({field:"paymentMode",text:"Wybierz formę przekazania środków."});
    if(data.paymentMode==="transfer"){
      for(const [field,label]of [["bankOwner","właściciela konta"],["bankName","nazwę banku"]])if(!String(data[field]||"").trim())errors.push({field,text:`Podaj ${label}.`});
      if(!validBankAccount(data.bankAccount))errors.push({field:"bankAccount",text:"Podaj poprawny polski numer rachunku: 26 cyfr NRB lub PL i 26 cyfr (IBAN)."});
    }
    return errors;
  }
  function applicationItems(data){
    const items=[{subject:data.subject||"",orderNumber:data.orderNumber||""}];
    if(data.itemCount==="2" || (!data.itemCount && (data.subject2 || data.orderNumber2)))items.push({subject:data.subject2||"",orderNumber:data.orderNumber2||""});
    return items;
  }
  // NFZ eZWM identifier specification v2.0. The 9-character issuer codes belong to NFZ.
  function parseNfzOrderNumber(value){
    const input=String(value??"").trim().toUpperCase().replace(/\s*[-‐‑‒–—−]\s*/gu,"-");
    const electronic=input.match(/^5-([A-Z0-9]{8}|NFZ[A-Z0-9]{6})-(\d{8})$/u)
      ||input.match(/^5([A-Z0-9]{8}|NFZ[A-Z0-9]{6})(\d{8})$/u);
    if(electronic)return `5-${electronic[1]}-${electronic[2]}`;
    const paper=input.match(/^([01])-(\d{2})-(\d{9})-(\d)$/u)||input.match(/^([01])(\d{2})(\d{9})(\d)$/u);
    if(paper&&paper[3]!=="000000000")return paper.slice(1).join("-");
    return "";
  }
  function nfzOrderNumberWarning(value){
    const input=String(value??"").trim();
    if(!input)return "";
    const compact=input.replace(/\s/gu,"");
    if(/^\d{4}$/u.test(compact))return "Wpisz pełny identyfikator zlecenia NFZ, nie 4-cyfrowy PIN.";
    if(/^\d{11}$/u.test(compact))return "Wpisz identyfikator zlecenia NFZ, nie numer PESEL.";
    if(parseNfzOrderNumber(input))return "";
    if(/^T5/iu.test(compact))return "To identyfikator testowy. Przepisz numer z właściwego zlecenia NFZ.";
    return "Sprawdź format identyfikatora zlecenia NFZ i przepisz cały numer z dokumentu.";
  }
  function nfzOrderNumberIssues(data){
    return orderNumberFields.slice(0,applicationItems(data).length).flatMap(field=>{
      const text=nfzOrderNumberWarning(data[field]);
      return text?[{field,text}]:[];
    });
  }
  function placements(data) {
    const result = [];
    const add = (page, field, x, y, width = 360, height = 13, text = data[field]) => {
      if (text !== "" && text != null) result.push({page, field, x, y, width, height, text: String(text)});
    };
    const cell = (page, field, top, bottom, x = 203.5, right = 563) => add(page, field, x, top + 3, right - x, bottom - top - 6);
    const tick = (page, field, x, y) => add(page, field, x, y, 10, 11, "X");
    if (data.personRole === "ward") {
      cell(2,"firstName",522.6,542.2);cell(2,"middleName",542.2,561.9);cell(2,"surname",561.9,581.6);
      cell(2,"pesel",581.6,601.3);cell(2,"birthDate",601.3,620.7);
      cell(2,"province",690.7,710.4);cell(2,"county",710.4,730.1);cell(2,"municipality",730.1,749.7);
      cell(2,"city",749.7,769.4);cell(2,"street",769.4,788.2);
      cell(3,"house",59.8,78.1);cell(3,"flat",78.1,97.8);cell(3,"postal",97.8,117.5);cell(3,"postOffice",117.5,137.2);cell(3,"phone",137.2,156.9);cell(3,"email",156.9,176.7);
      if (data.gender) tick(2,"gender",data.gender === "male" ? 205.2 : 285.9,625.9);
      if (["city","village"].includes(data.localityType)) tick(3,"localityType",201.8,data.localityType === "city" ? 181.6 : 195.4);
    } else {
      cell(1, "role", 307.6, 340.7, 203.5, 563);
      cell(1,"firstName",578.8,598.5);cell(1,"middleName",598.5,618.3);cell(1,"surname",618.3,638);
      cell(1,"pesel",638,658.4);cell(1,"birthDate",658.4,677.3);
      cell(1,"province",735.6,755.3);cell(1,"county",755.3,774.9);cell(1,"municipality",774.9,793.8);
      cell(2,"city",59.8,78.1);cell(2,"street",78.1,97.8);cell(2,"house",97.8,117.5);cell(2,"flat",117.5,137.2);
      cell(2,"postal",137.2,156.9);cell(2,"postOffice",156.9,176.7);cell(2,"phone",196.4,216);cell(2,"email",216,235);
      if (["city","village"].includes(data.localityType)) {
        tick(2,"localityType",data.localityType === "city" ? 202.6 : 286.7,181.6);
        for(const [text,x]of [["Miasto",216.8],["Wieś",300.9]]){
          add(2,"localityType",x,181.6,65,11.5,text);result.at(-1).checkbox=true;
        }
      }
      if (data.sameAddress) tick(2,"sameAddress",28.6,259.5);
      if (data.gender) tick(1,"gender",data.gender === "male" ? 201.8 : 282.4,682.2);
    }
    if (data.sameAddress === false) {
      for (const [field, top, bottom] of [["correspondenceProvince",294,313.7],["correspondenceCounty",313.7,333.4],["correspondenceMunicipality",333.4,353.1],["correspondenceCity",353.1,372.8],["correspondenceStreet",372.8,392.5],["correspondenceHouse",392.5,412.2],["correspondenceFlat",412.2,431.9],["correspondencePostal",431.9,451.6],["correspondencePostOffice",451.6,471.3]]) cell(2,field,top,bottom);
    }
    const groupY={I:440.3,II:454.1,III:467.9,none:481.7};
    if (groupY[data.invalidityGroup]) tick(3,"invalidityGroup",201.8,groupY[data.invalidityGroup]);
    const incapacity=incapacityOptions.find(([key])=>key===data.incapacity);
    if (incapacity) tick(3,"incapacity",201.8,incapacity[2]);
    const degreeY = {severe: 312.9, moderate: 326.7, mild: 340.5, none: 354.3};
    if (degreeY[data.degree]) tick(3,"degree",201.8,degreeY[data.degree]);
    if (data.certificateValidity === "indefinite") tick(3,"certificateValidity",201.8,373.6);
    if (data.certificateValidity === "periodic") {tick(3,"certificateValidity",201.8,387.4);add(3,"certificateUntil",352,387,185,13);}
    cell(3,"certificateNumber",415.8,435.3,203.5,563);
    for(const code of selectedDisabilities(data)){
      const disability=disabilityTypes.find(([value])=>value===code);
      tick(4,"disabilityType",201.5,disability[2]);
    }
    if(["yes","no"].includes(data.combinedDisability))tick(4,"combinedDisability",201.5,data.combinedDisability==="yes"?332.7:346.5);
    if(data.combinedDisability==="yes"&&["2","3"].includes(data.disabilityCauseCount))tick(4,"disabilityCauseCount",201.5,data.disabilityCauseCount==="2"?490:503.8);
    const careX={yes:28.3,no:64.1,unknown:99.3};
    if(careX[data.careHome]!==undefined)tick(4,"careHome",careX[data.careHome],598.8);
    const householdX={individual:28.3,shared:118.3};
    if(householdX[data.householdType]!==undefined)tick(4,"householdType",householdX[data.householdType],632.1);
    const paymentY={transfer:551.2,cash:660.2,contractor:674.0};
    if(paymentY[data.paymentMode]!==undefined)tick(5,"paymentMode",28.3,paymentY[data.paymentMode]);
    if(data.paymentMode==="transfer"){
      cell(5,"bankOwner",583.6,616.8,185,563);cell(5,"bankName",616.8,636.5,185,563);
      add(5,"bankAccount",185,639.5,378,13.7,formatBankAccount(data.bankAccount));
    }
    const income=parseMoney(data.monthlyIncome);
    if(income!==null)add(4,"monthlyIncome",28.3,657.7,230,14,money(income));
    if(/^[1-9]\d?$/u.test(data.householdSize||""))add(4,"householdSize",28.3,699.1,230,14);
    const items=applicationItems(data);
    if(items.length===1){cell(5,"subject",224.6,244.2,185,563);cell(5,"orderNumber",244.2,264,185,563);}
    else{
      for(const [field,y,height]of [["subject",226,16.8],["orderNumber",245.6,17]]){
        const content=field==="subject"?String(items[0].subject||"").trim().replace(/\s+/gu," ")
          :items.map((item,index)=>`${index+1}. ${String(item.orderNumber||"").trim().replace(/\s+/gu," ")}`).join("\n");
        if(!content)continue;
        add(5,field,185,y,378,height,content);
        result.at(-1).fit={maxSize:field==="subject"?10.5:8,minSize:6.5,wrap:false,...(field==="orderNumber"?{numberWidth:18}:{})};
      }
    }
    const sums = amounts(data);
    for (const [key, y, bottom, totalY, totalBottom] of [["cost",264,283.7,420.9,440.7],["nfz",283.7,303.4,440.7,460.4],["own",303.4,336.7,460.4,480.1],["requested",336.7,368.9,480.1,512.5]]) {
      if (sums[key] !== null) {add(5,key,185,y+3,378,bottom-y-6,money(sums[key]));add(5,`${key}Total`,240,totalY+3,323,totalBottom-totalY-6,money(sums[key]));}
    }
    for(const item of result)if(uppercaseFields.includes(item.field))item.text=item.text.toLocaleUpperCase("pl-PL");
    return result;
  }
  function fitText(text, width, height, measure, options={}) {
    for (let size = options.maxSize??10.5; size >= (options.minSize??8); size -= options.wrap===false?0.25:0.5) {
      const lines = options.wrap===false?String(text).split("\n"):[];let line = "";
      if(options.wrap!==false)for (const character of String(text)) {
        if (character === "\n" || measure(line + character, size) > width - 2) {lines.push(line);line = character === "\n" ? "" : character;}
        else line += character;
      }
      if(options.wrap!==false)lines.push(line);
      if (lines.length * size * 1.05 <= height && lines.every(line => measure(options.numberWidth?line.replace(/^\d+\.\s/u,""):line,size) <= width-2-(options.numberWidth||0))) return {text: lines.join("\n"), size};
    }
    return null;
  }
  function draftValidate(data, validPesel) {
    const errors = [...correspondenceIssues(data),...disabilityIssues(data),...nfzOrderNumberIssues(data),...incapacityIssues(data)];
    for (const key of ["firstName", "surname"]) if (!String(data[key] || "").trim()) errors.push({field:key,text:"Wpisz imię i nazwisko osoby."});
    for (const key of ["firstName","surname"]) if (data[key] && !/[\p{L}]/u.test(data[key])) errors.push({field:key,text:"Wpisz poprawne imię i nazwisko."});
    if (data.gender && !["male","female"].includes(data.gender)) errors.push({field:"gender",text:"Sprawdź oznaczenie płci."});
    if (data.localityType && !["city","village"].includes(data.localityType)) errors.push({field:"localityType",text:"Sprawdź rodzaj miejscowości."});
    if (data.invalidityGroup && !["I","II","III","none"].includes(data.invalidityGroup)) errors.push({field:"invalidityGroup",text:"Sprawdź grupę inwalidzką."});
    if (data.pesel && !validPesel(data.pesel)) errors.push({field:"pesel",text:"Sprawdź PESEL: 11 cyfr i prawidłowa suma kontrolna."});
    if (data.postal && !/^\d{2}-\d{3}$/u.test(data.postal)) errors.push({field:"postal",text:"Kod pocztowy: 00-000."});
    if (data.phone && !/^(?:(?:48|0048))?\d{9}$/u.test(data.phone.replace(/\D/gu,""))) errors.push({field:"phone",text:"Wpisz prawidłowy numer telefonu."});
    for(const [key,values]of [["careHome",["yes","no","unknown"]],["householdType",["individual","shared"]],["paymentMode",["transfer","cash","contractor"]]])if(data[key]&&!values.includes(data[key]))errors.push({field:key,text:"Sprawdź wybraną opcję."});
    if(data.paymentMode==="transfer"&&data.bankAccount&&!validBankAccount(data.bankAccount))errors.push({field:"bankAccount",text:"Numer rachunku ma nieprawidłową długość lub sumę kontrolną."});
    if (data.email && data.email !== "-" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(data.email)) errors.push({field:"email",text:"Sprawdź adres e-mail."});
    if(data.itemCount && !["1","2"].includes(data.itemCount))errors.push({field:"itemCount",text:"Wybierz jeden lub dwa przedmioty."});
    for (const key of ["cost","nfz","requested"]) if (data[key] && parseMoney(data[key]) === null) errors.push({field:key,text:"Sprawdź kwotę: użyj cyfr i maksymalnie dwóch miejsc po przecinku."});
    if(data.monthlyIncome && parseMoney(data.monthlyIncome)===null)errors.push({field:"monthlyIncome",text:"Podaj nieujemny dochód z maksymalnie dwoma miejscami po przecinku."});
    if(data.householdSize && !/^[1-9]\d?$/u.test(data.householdSize))errors.push({field:"householdSize",text:"Liczba osób musi być liczbą całkowitą od 1 do 99."});
    if (amounts(data).own < 0) errors.push({field:"nfz",text:"Dofinansowanie NFZ przekracza koszt zakupu."});
    if (amounts(data).remaining < 0) errors.push({field:"requested",text:"Suma dofinansowań przekracza koszt zakupu."});
    return errors;
  }
  function create(a) {
    const document = a.document, host = document.getElementById("mailMergeNotebook"), fields = new Map(), labels = new Map(), choiceGroups = new Map(), disabilityChecks=[];
    const checklist = new Map();
    let checklistPreviouslySaved = false, checklistValidationRequested = false;
    let geoPromise = null, geoIndex = null, postalSequence = 0, deferredPostal = false, rows = [], total = 0, offset = 0, editingId = "", editingRevision = null, newId = "";
    let dirty = false, busy = false, ready = false, printBusy = false, cleanupPrint = null, pendingPrint = null;
    let editingYear = 0;
    let generation = 0, session = 0, readSequence = 0, geoSequence = 0, previewTimer, searchTimer, writeRequest = null;
    let autoPostal="", autoPostOffice="", addressPostal="", autoGender="", printPages=7, schemaVersion=0;
    let correspondenceSequence=0, correspondencePostal="", autoCorrespondencePostal="";
    let periodicDate="", activeTemplate=null, candidateTemplate=null, templateImportController=null;
    const addressHistory=new Map();
    const q = id => document.getElementById(id), authorized = () => (a.access?a.access():a.owner()) && Boolean(a.user());
    const node = (tag, cls, text) => {const value=document.createElement(tag);if(cls)value.className=cls;if(text!==undefined)value.textContent=text;return value;};
    const button = (text, action, cls="reset-filters-btn") => {
      const value=node("button",cls,text);value.type="button";
      value.addEventListener("click",()=>{if(authorized() && !busy) return action();});return value;
    };
    const message = text => {q("mailMergeMessage").textContent=text;};
    function lock(value) {
      busy=value;host.setAttribute("aria-busy",String(value));
      fields.forEach(input=>{input.disabled=value;});
      for(const control of host.querySelectorAll("button"))control.disabled=value;
      for(const control of host.querySelectorAll(".mail-merge-submitted-check"))control.disabled=value||schemaVersion<13;
      for(const control of host.querySelectorAll(".mail-merge-print-selection"))control.disabled=value;
      q("mailMergeYearFilter").disabled=value||schemaVersion<15;
      if(!value){q("mailMergePrevious").disabled=offset===0;q("mailMergeNext").disabled=offset+rows.length>=total;}
      updateConditionalFields();updateTemplateControls();updatePrintMode();
      if(!value && deferredPostal){deferredPostal=false;void syncCityFromPostal();}
    }
    async function rpc(name,args={},allowMissing=false) {
      if(!authorized())throw new Error("Zaloguj się na konto SATIS lub gabinet.");
      const account=a.user(), epoch=session, result=await a.rpc(name,args);
      if(!authorized() || account!==a.user() || epoch!==session)throw new Error("Sesja została zakończona.");
      if(result.error){
        const code=result.error.code;
        if(allowMissing&&["PGRST202","42883"].includes(code))return null;
        if(["PGRST202","PGRST205","42P01","42883"].includes(code)){ready=false;throw new Error("Baza PCPR Żywiec nie jest jeszcze uruchomiona. W SQL Editor Supabase uruchom plik supabase-mail-merge.sql, a następnie kliknij Odśwież listę.");}
        throw new Error(code==="PT409"?"Dane zmieniły się na innym komputerze. Wczytaj osobę ponownie przed zapisem."
          :["PT423","23505"].includes(code)?"Osoba z tym numerem PESEL już istnieje dla tego roku. Wyszukaj i otwórz jej wpis."
          :code==="42501"?"Baza nie przyznała dostępu do PCPR Żywiec. Sprawdź uprawnienia."
          :code==="22023"?"Sprawdź dane osoby, PESEL i format wpisanych kwot."
          :"Baza nie potwierdziła operacji. Dane formularza pozostają bez zmian. Spróbuj ponownie.");
      }
      return result.data;
    }
    function enrich(data) {
      const uppercase=Object.fromEntries(uppercaseFields.filter(key=>!correspondenceFields.includes(key)||Object.hasOwn(data,key)).map(key=>[key,String(data[key]||"").toLocaleUpperCase("pl-PL")]));
      for(const key of orderNumberFields)uppercase[key]=parseNfzOrderNumber(data[key])||uppercase[key];
      return {...data,bankAccount:bankDigits(data.bankAccount),...uppercase,itemCount:data.itemCount||((data.subject2||data.orderNumber2)?"2":"1"),certificateUntil:data.certificateValidity==="indefinite"?"":data.certificateUntil||"",birthDate:a.validPesel(data.pesel)?a.birthDate(data.pesel):"",
        role:data.firstName && data.personRole!=="ward"?"we własnym imieniu":"",
        gender:a.validPesel(data.pesel)?Number(data.pesel[9])%2?"male":"female":data.gender||""};
    }
    function read() {
      const data=Object.fromEntries(personal.map(key=>[key,fields.get(key).value.trim()]));
      const selected=disabilityChecks.filter(input=>input.checked).map(input=>input.value);
      data.disabilityType=selected[0]||"";
      if(selected.length>1)data.disabilityTypes=selected;
      for(const key of ["combinedDisability","disabilityCauseCount"]){const value=fields.get(key).value;if(value)data[key]=value;}
      if(data.combinedDisability!=="yes")delete data.disabilityCauseCount;
      if(!data.disabilityType)delete data.disabilityType;
      data.sameAddress=fields.get("sameAddress").checked;
      for(const key of correspondenceFields)if(data.sameAddress || !data[key])delete data[key];
      if(a.iso(data.certificateUntil))data.certificateUntil=a.date(a.iso(data.certificateUntil));
      if(data.itemCount!=="2"){data.subject2="";data.orderNumber2="";}
      if(data.paymentMode!=="transfer")for(const key of ["bankOwner","bankName","bankAccount"])data[key]="";
      const checked=Object.fromEntries([...checklist].filter(([,input])=>input.checked).map(([key])=>[key,true]));
      if(Object.keys(checked).length||checklistPreviouslySaved)data.submissionChecklist=checked;
      return enrich(data);
    }
    function updateSubmissionChecklist() {
      let count=0;
      for(const input of checklist.values()){
        input.disabled=busy;
        if(input.checked)count++;
        if(checklistValidationRequested&&!input.checked)input.setAttribute("aria-invalid","true");
        else input.removeAttribute("aria-invalid");
      }
      q("mailMergeChecklistProgress").textContent=`Sprawdzone: ${count} / ${checklist.size}`;
      const dial=q("mailMergeReferralCall"),phone=patientPhoneHref(fields.get("phone").value);
      dial.hidden=!phone||busy;
      if(phone)dial.setAttribute("href",phone);else dial.removeAttribute("href");
    }
    function updateConditionalFields(restore=false){
      updateSubmissionChecklist();
      const indefinite=fields.get("certificateValidity").value==="indefinite",until=fields.get("certificateUntil"),second=fields.get("itemCount").value==="2";
      if(indefinite){if(until.value)periodicDate=until.value;until.value="";until.setCustomValidity("");until.removeAttribute("aria-invalid");}
      else if(restore&&!until.value&&periodicDate)until.value=periodicDate;
      until.disabled=busy||indefinite;until.placeholder=indefinite?"Nie dotyczy":"";
      labels.get("certificateUntil").classList.toggle("mail-merge-muted",indefinite);
      const coupled=fields.get("combinedDisability").value==="yes",count=fields.get("disabilityCauseCount");
      if(!coupled){count.value="";count.setCustomValidity("");count.removeAttribute("aria-invalid");}
      count.disabled=busy||!coupled;labels.get("disabilityCauseCount").classList.toggle("mail-merge-muted",!coupled);
      for(const input of disabilityChecks)input.disabled=busy;
      const disabilityWarning=q("mailMergeDisabilityWarning");
      disabilityWarning.textContent=disabilitySelectionWarning({disabilityTypes:disabilityChecks.filter(input=>input.checked).map(input=>input.value),combinedDisability:fields.get("combinedDisability").value,disabilityCauseCount:count.value});
      disabilityWarning.hidden=!disabilityWarning.textContent;
      updateCertificateNotice();
      for(const key of ["subject2","orderNumber2"]){labels.get(key).hidden=!second;fields.get(key).disabled=busy||!second;}
      for(const count of [1,2])q(`mailMergeItemCount${count}`).setAttribute("aria-pressed",String(count===(second?2:1)));
      q("mailMergeFundingNote").textContent=second?"Kwoty poniżej dotyczą łącznie obu przedmiotów.":"Kwoty poniżej dotyczą jednego przedmiotu.";
      const transfer=fields.get("paymentMode").value==="transfer";
      q("mailMergeContractorAccount").checked=fields.get("paymentMode").value==="contractor";
      q("mailMergeContractorAccount").disabled=busy;
      for(const key of ["bankOwner","bankName","bankAccount"]){
        fields.get(key).disabled=busy||!transfer;labels.get(key).classList.toggle("mail-merge-muted",!transfer);
        if(!transfer){fields.get(key).setCustomValidity("");fields.get(key).removeAttribute("aria-invalid");}
      }
      const sameAddress=fields.get("sameAddress").checked;
      q("mailMergeCorrespondence").hidden=sameAddress;
      for(const key of correspondenceFields){
        const input=fields.get(key);input.disabled=busy||sameAddress;
        if(sameAddress){input.setCustomValidity("");input.removeAttribute("aria-invalid");}
      }
      updateBankNotice();updateRequiredHints();
    }
    function updateRequiredHints(){
      const data=read(),missing=new Set(validate(data,a.validPesel,schemaVersion>=14).filter(error=>!String(data[error.field]??"").trim()).map(error=>error.field));
      for(const [key,label]of labels){
        const input=fields.get(key),active=!label.hidden&&!input.readOnly&&(key!=="certificateUntil"||data.certificateValidity==="periodic")&&(!["bankOwner","bankName","bankAccount"].includes(key)||data.paymentMode==="transfer");
        input.classList.toggle("mail-merge-required-empty",active&&missing.has(key));
      }
      updateChoiceControls();
    }
    function updateChoiceControls(){
      for(const [key,{group,radios}]of choiceGroups){
        const field=fields.get(key);group.classList.toggle("mail-merge-choice-missing",!field.value);
        if(field.value){field.setCustomValidity("");field.removeAttribute("aria-invalid");group.removeAttribute("aria-invalid");}
        for(const radio of radios){radio.checked=radio.value===field.value;radio.disabled=busy||field.disabled;if(field.value)radio.setCustomValidity("");}
      }
    }
    function updateBankNotice(){
      const input=fields.get("bankAccount"),active=fields.get("paymentMode").value==="transfer",warning=q("mailMergeBankWarning");
      const invalid=active&&Boolean(input.value.trim())&&!validBankAccount(input.value);
      warning.hidden=!invalid;warning.textContent=invalid?"Nieprawidłowy numer rachunku. Wpisz 26 cyfr NRB lub PL i 26 cyfr; sprawdzana jest również suma kontrolna.":"";
      labels.get("bankAccount").classList.toggle("mail-merge-bank-invalid",invalid);
    }
    function updateOrderNumberNotice(key) {
      const input=fields.get(key),notice=q(`mailMergeOrderWarning-${key}`);
      const hadWarning=!notice.hidden;
      const warning=key==="orderNumber2"&&fields.get("itemCount").value!=="2"?"":nfzOrderNumberWarning(input.value);
      notice.hidden=!warning;notice.textContent=warning;
      if(warning)input.setAttribute("aria-invalid","true");
      else if(hadWarning||input.value.trim())input.removeAttribute("aria-invalid");
      if(hadWarning||input.value.trim())input.setCustomValidity(warning);
    }
    function updateCertificateNotice(){
      const input=fields.get("certificateUntil"),label=labels.get("certificateUntil"),warning=q("mailMergeCertificateWarning");
      const today=a.today?.()||new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw"}).format(new Date());
      const notice=certificateExpiry({certificateValidity:fields.get("certificateValidity").value,certificateUntil:input.value},today);
      warning.textContent=notice?.text||"";warning.hidden=!notice;
      warning.className=`mail-merge-certificate-warning${notice?` mail-merge-certificate-${notice.level}`:""}`;
      for(const level of ["soon","expired"])label.classList.toggle(`mail-merge-certificate-${level}`,notice?.level===level);
    }
    function normalizeFields() {
      let updated=false;
      const put=(key,value)=>{if(fields.get(key).value!==value){fields.get(key).value=value;updated=true;}};
      for(const key of ["firstName","middleName","surname","municipality","postOffice","bankOwner"])put(key,a.name(fields.get(key).value));
      for(const key of ["county","province"]){
        const value=fields.get(key).value.trim(),bracket=value.indexOf("(");
        put(key,bracket<0?a.name(value):`${a.name(value.slice(0,bracket))} ${value.slice(bracket)}`);
      }
      for(const key of ["correspondenceCity","correspondencePostOffice"])put(key,a.city(fields.get(key).value));
      for(const key of ["correspondenceMunicipality","correspondenceCounty","correspondenceProvince"])put(key,a.name(fields.get(key).value));
      const correspondenceStreet=fields.get("correspondenceStreet").value;
      put("correspondenceStreet",correspondenceStreet.trim()==="-"?"-":a.street?a.street(correspondenceStreet):a.name(correspondenceStreet));
      put("correspondencePostal",a.postal(fields.get("correspondencePostal").value));
      put("city",a.city(fields.get("city").value));
      put("street",fields.get("street").value.trim() === "-" ? "-" : a.street?a.street(fields.get("street").value):a.name(fields.get("street").value));
      for(const key of ["house","flat"])put(key,fields.get(key).value.trim().toLocaleUpperCase("pl-PL"));
      for(const key of uppercaseFields)put(key,fields.get(key).value.toLocaleUpperCase("pl-PL"));
      for(const key of orderNumberFields){
        const canonical=parseNfzOrderNumber(fields.get(key).value);
        if(canonical)put(key,canonical);
      }
      if(fields.get("certificateValidity").value==="indefinite")put("certificateUntil","");
      put("bankName",fields.get("bankName").value.trim().replace(/\s+/gu," "));put("bankAccount",formatBankAccount(fields.get("bankAccount").value));
      put("postal",a.postal(fields.get("postal").value));put("phone",a.phone(fields.get("phone").value));
      return updated;
    }
    function rememberAddress(data) {
      if(/^\d{2}-\d{3}$/u.test(data.postal||"") && data.city){
        const entry={postalCode:data.postal,city:data.city,street:data.street||""};
        addressHistory.set(JSON.stringify(entry),entry);
      }
    }
    function addressEntries(){
      const reference=Object.keys(geoIndex?.data.postalCodes||{}).flatMap(code=>geographyPostalMatches(geoIndex,code).map(item=>({postalCode:code,city:item.city,street:""})));
      const entries=[...(a.postalEntries?.()||[]),...addressHistory.values(),...reference];
      return geoIndex?.data.countyScope?entries.filter(entry=>geographyMatches(geoIndex,entry.city).length):entries;
    }
    async function getGeography(){
      if(!geoPromise)geoPromise=a.loadGeography().then(geographyIndex).catch(()=>{geoPromise=null;throw new Error("Słownik adresowy jest niedostępny. Sprawdź połączenie lub uzupełnij region ręcznie.");});
      const index=await geoPromise;geoIndex=index;return index;
    }
    function applyGeography(item){
      let updated=false;
      for(const key of ["municipality","county","province"]){
        if(!item[key])continue;
        const value=key==="county"&&item[key].includes("(")?item[key]:a.name(item[key]);
        if(fields.get(key).value!==value){fields.get(key).value=value;updated=true;}
      }
      if(item.kind){const value=item.kind==="miasto"?"city":"village";if(fields.get("localityType").value!==value){fields.get("localityType").value=value;updated=true;}}
      if(item.postOffice)updated=updatePostOffice(a.city(item.postOffice))||updated;
      addressChanged(updated);
    }
    function addressChanged(updated){if(updated){dirtyState();updateAmounts();renderPreview();}}
    function updatePostOffice(city,force=false){
      const field=fields.get("postOffice");
      if(force || !field.value || field.value===autoPostOffice){const changed=field.value!==city;field.value=city;autoPostOffice=city;return changed;}
      return false;
    }
    function clearRegion(){geoSequence++;for(const key of ["municipality","county","province","localityType"])fields.get(key).value="";q("mailMergeGeoChoices").replaceChildren();}
    async function syncCityFromPostal() {
      if(!authorized()||busy)return;
      const code=fields.get("postal").value,city=fields.get("city"),choices=q("mailMergePostalChoices"),sequence=++postalSequence,epoch=session;choices.replaceChildren();
      // A changed code invalidates the whole postal address, including loaded/manual values.
      if(addressPostal && code!==addressPostal){
        city.value="";clearRegion();updatePostOffice("",true);addressChanged(true);
      }
      addressPostal=code;
      if(!/^\d{2}-\d{3}$/u.test(code))return;
      let geo;
      try{geo=await getGeography();}catch(error){if(authorized()&&epoch===session&&sequence===postalSequence)choices.append(node("span","document-form-note",error.message));return;}
      if(!authorized()||epoch!==session||sequence!==postalSequence||code!==fields.get("postal").value)return;
      if(busy){deferredPostal=true;return;}
      const verified=geographyPostalMatches(geo,code),candidates=[];
      if(verified.length)candidates.push(...verified);
      else{
        const names=new Map();for(const entry of addressEntries())if(entry.postalCode===code)names.set(normalize(entry.city),a.city(entry.city));
        const known=a.cityForPostal(code);if(known)names.set(normalize(known),a.city(known));
        for(const name of names.values()){
          const matches=geographyMatches(geo,name);
          if(matches.length===1)candidates.push(matches[0]);
          else if(matches.length)candidates.push(...matches);
          else if(!geo.data.countyScope)candidates.push({city:name});
        }
      }
      const apply=item=>{
        if(!authorized()||busy||epoch!==session||sequence!==postalSequence||code!==fields.get("postal").value)return;
        if(city.value!==item.city)clearRegion();city.value=item.city;
        const postChanged=updatePostOffice(a.city(item.postOffice||item.city),true);
        choices.replaceChildren();addressChanged(true);applyGeography(item);
        if(postChanged)renderPreview();if(!item.id)void resolveGeo();
      };
      const matching=candidates.filter(item=>normalize(item.city)===normalize(city.value));
      if(candidates.length===1){apply(candidates[0]);return;}
      if(matching.length===1){apply(matching[0]);return;}
      if(candidates.length){
        city.value="";clearRegion();updatePostOffice("",true);
        applyGeography(sharedGeography(candidates));addressChanged(true);
      }
      if(candidates.length){
        choices.append(node("span","document-form-note",candidates.length>1?"Kod obejmuje kilka miejscowości. Wspólne dane administracyjne uzupełniono, jeśli są jednoznaczne. Wybierz miejscowość:":"Kod i wpisana miejscowość mogą się różnić. Wybierz właściwą miejscowość lub popraw kod:"));
        candidates.forEach(item=>choices.append(button(`${code} · ${item.city}${item.municipality?` · gm. ${item.municipality}`:""}`,()=>apply(item))));
      }else if(geo.data.countyScope){
        const known=a.cityForPostal(code);
        const text=known&&!geographyMatches(geo,known).length
          ?`Uwaga: kod ${code} wskazuje miejscowość spoza powiatu żywieckiego. Uzupełnij adres ręcznie i sprawdź właściwy PCPR.`
          :`Uwaga: kod ${code} nie jest potwierdzony w lokalnym wykazie powiatu żywieckiego. Może być spoza powiatu. Wpisz miejscowość i sprawdź adres.`;
        const warning=node("span","mail-merge-message",text);warning.setAttribute("role","status");choices.append(warning);
      }else choices.append(node("span","document-form-note","Brak powiązania kodu w słowniku i historii. Wpisz miejscowość, aby dobrać gminę, powiat i województwo z GUS."));
    }
    function syncPostalFromCity() {
      if(!authorized()||busy)return;
      postalSequence++;
      const city=fields.get("city").value,postal=fields.get("postal"),choices=q("mailMergePostalChoices");choices.replaceChildren();
      if(!city)return;
      if(geoIndex?.data.countyScope && !geographyMatches(geoIndex,city).length){
        choices.append(node("span","mail-merge-message","Miejscowość nie występuje w słowniku powiatu żywieckiego. Sprawdź adres i właściwy PCPR; pola możesz uzupełnić ręcznie."));return;
      }
      const suggestion=a.postalSuggestion?.(city,fields.get("street").value,addressEntries())||{code:"",codes:[]};
      if(suggestion.code && (!postal.value||postal.value===autoPostal)){
        const updated=postal.value!==suggestion.code;postal.value=suggestion.code;autoPostal=suggestion.code;addressChanged(updated);
      }else if(suggestion.codes.length && !suggestion.codes.includes(postal.value)){
        choices.append(node("span","document-form-note","Kody z zapisanych adresów — wybierz właściwy lub wpisz ręcznie:"));
        suggestion.codes.forEach(code=>choices.append(button(code,()=>{
          postal.value=code;autoPostal=code;addressPostal="";choices.replaceChildren();addressChanged(true);return syncCityFromPostal();
        })));
      }else if(!postal.value && !suggestion.codes.length)choices.append(node("span","document-form-note","Brak kodu w zapisanych adresach. Uzupełnij go ręcznie."));
      addressPostal=postal.value;
      const verified=geographyPostalMatches(geoIndex,postal.value).find(item=>normalize(item.city)===normalize(city));
      addressChanged(updatePostOffice(verified?.postOffice||city));
    }
    async function syncCorrespondenceAddress(source="postal") {
      if(!authorized()||busy||fields.get("sameAddress").checked)return;
      const sequence=++correspondenceSequence,epoch=session,postal=fields.get("correspondencePostal"),city=fields.get("correspondenceCity"),choices=q("mailMergeCorrespondenceChoices");
      choices.replaceChildren();
      const clear=()=>{for(const key of ["correspondenceCity","correspondencePostOffice","correspondenceMunicipality","correspondenceCounty","correspondenceProvince"])fields.get(key).value="";};
      if(source==="postal"&&correspondencePostal&&correspondencePostal!==postal.value){clear();addressChanged(true);}
      correspondencePostal=postal.value;
      const code=postal.value,name=city.value;
      if(source==="postal"&&!/^\d{2}-\d{3}$/u.test(code)||source==="city"&&!name)return;
      let geo;try{geo=await getGeography();}catch(error){if(authorized()&&epoch===session&&sequence===correspondenceSequence)choices.append(node("span","document-form-note",error.message));return;}
      if(!authorized()||busy||fields.get("sameAddress").checked||epoch!==session||sequence!==correspondenceSequence||postal.value!==code||city.value!==name)return;
      const apply=item=>{
        if(!authorized()||busy||fields.get("sameAddress").checked||epoch!==session||sequence!==correspondenceSequence)return;
        for(const [key,value]of Object.entries({City:item.city,PostOffice:item.postOffice||item.city,Municipality:item.municipality,County:item.county,Province:item.province}))if(value)fields.get(`correspondence${key}`).value=a.city(value);
        choices.replaceChildren();addressChanged(true);
      };
      if(source==="postal"){
        const matches=geographyPostalMatches(geo,code),matching=matches.filter(item=>normalize(item.city)===normalize(name));
        if(matches.length===1){apply(matches[0]);return;}
        if(matching.length===1){apply(matching[0]);return;}
        if(matches.length){
          const shared=sharedGeography(matches);for(const key of ["postOffice","municipality","county","province"])if(shared[key])fields.get(`correspondence${key[0].toUpperCase()+key.slice(1)}`).value=a.city(shared[key]);
          choices.append(node("span","document-form-note","Wybierz miejscowość adresu korespondencyjnego:"));
          matches.forEach(item=>choices.append(button(`${code} · ${item.city}`,()=>apply(item))));addressChanged(true);
        }else choices.append(node("span","document-form-note","Kod adresu korespondencyjnego nie jest potwierdzony w wykazie powiatu żywieckiego. Uzupełnij adres ręcznie."));
      }else{
        const matches=geographyMatches(geo,name);
        if(matches.length===1)apply(matches[0]);
        else if(matches.length){choices.append(node("span","document-form-note","Wybierz gminę adresu korespondencyjnego:"));matches.forEach(item=>choices.append(button(`${item.city} · ${item.municipality}`,()=>apply(item))));}
        const codes=Object.keys(geo.data.postalCodes||{}).filter(value=>geographyPostalMatches(geo,value).some(item=>normalize(item.city)===normalize(name)));
        const suggestion=a.postalSuggestion?.(name,fields.get("correspondenceStreet").value,addressEntries());
        if(!codes.length&&suggestion?.code)codes.push(suggestion.code);
        if(codes.length===1&&(!postal.value||postal.value===autoCorrespondencePostal)){postal.value=codes[0];autoCorrespondencePostal=codes[0];correspondencePostal=codes[0];addressChanged(true);}
        else if(codes.length&&!codes.includes(postal.value)){choices.append(node("span","document-form-note","Wybierz kod adresu korespondencyjnego:"));codes.forEach(value=>choices.append(button(value,()=>{postal.value=value;correspondencePostal="";return syncCorrespondenceAddress();})));}
        const verified=geographyPostalMatches(geo,postal.value).filter(item=>normalize(item.city)===normalize(name));
        if(verified.length===1)apply(verified[0]);
      }
    }
    function updateBirth() {
      const input=fields.get("pesel");input.value=input.value.replace(/\D/gu,"").slice(0,11);
      fields.get("birthDate").value=a.validPesel(input.value)?a.birthDate(input.value):"";
      const gender=fields.get("gender");
      if(a.validPesel(input.value)){gender.value=Number(input.value[9])%2?"male":"female";autoGender=gender.value;}
      else if(autoGender && gender.value===autoGender){gender.value="";autoGender="";}
    }
    function updateAmounts() {
      const sums=amounts(read());fields.get("own").value=sums.own===null?"":money(sums.own);
      q("mailMergeOwn").textContent=sums.remaining===null?"—":`${money(sums.remaining)} zł`;
    }
    function issues(data, full=false) {
      const errors=full?[...draftValidate(data,a.validPesel),...validate(data,a.validPesel,schemaVersion===0||schemaVersion>=14)]:draftValidate(data,a.validPesel);
      if(data.pesel && a.validPesel(data.pesel) && a.age(data.pesel)<0)errors.push({field:"pesel",text:"Data urodzenia z PESEL-u nie może być w przyszłości."});
      if(data.certificateValidity!=="indefinite" && data.certificateUntil && !a.iso(data.certificateUntil))errors.push({field:"certificateUntil",text:"Wybierz prawidłową datę ważności orzeczenia."});
      if(full && data.personRole==="applicant" && a.validPesel(data.pesel) && a.age(data.pesel)<18)errors.push({field:"personRole",text:"Dla osoby niepełnoletniej wybierz dane podopiecznego. Dane opiekuna uzupełnij osobno."});
      const postalPlaces=geographyPostalMatches(geoIndex,data.postal);
      if(full && data.city && postalPlaces.length && !postalPlaces.some(item=>normalize(item.city)===normalize(data.city)))errors.push({field:"postal",text:"Kod pocztowy i miejscowość nie pasują do zweryfikowanego słownika. Sprawdź adres."});
      if(full)for(const item of placements(data))if(!fitText(item.text,item.width,item.height,a.measure,item.fit))errors.push({field:item.field,text:"Tekst nie mieści się w polu oryginalnego wniosku. Skróć go przed wydrukiem."});
      return errors;
    }
    function printIssues(data) {
      return [...issues(data,true),...submissionChecks
        .filter(([key])=>data.submissionChecklist?.[key]!==true)
        .map(([field,label])=>({field,text:`Przed wydrukiem potwierdź: ${label}.`}))];
    }
    function validateCurrentPrint(data) {
      checklistValidationRequested=true;
      updateSubmissionChecklist();
      const errors=printIssues(data);
      markIssues(errors);
      return !errors.length;
    }
    function markIssues(errors) {
      fields.forEach((input,key)=>{const error=errors.find(item=>item.field===key);input.setCustomValidity(error?.text||"");input.setAttribute("aria-invalid",String(Boolean(error)));});
      for(const [key,{group,radios}]of choiceGroups){
        const error=errors.find(item=>item.field===key);group.setAttribute("aria-invalid",String(Boolean(error)));radios[0].setCustomValidity(error?.text||"");
      }
      if(errors.length){
        message([...new Set(errors.map(item=>item.text))].join("\n"));
        const target=choiceGroups.get(errors[0].field)?.radios[0]||fields.get(errors[0].field)||checklist.get(errors[0].field);target?.focus();target?.reportValidity();
      }
      else message("");
    }
    function dirtyState(value=true) {
      dirty=value;q("mailMergeSave").classList.toggle("mail-merge-unsaved",value);
      q("mailMergeSave").textContent=value?"Zapisz zmiany":"Zapisz";
      q("mailMergeEditorTitle").textContent=(editingId?"Dane osoby · edycja":"Nowa osoba")
        +(schemaVersion>=15?` · ${editingYear||selectedYear()}`:"");
    }
    function pages(data, preview=false, count=printPages) {
      const fragment=document.createDocumentFragment(),marks=placements(data);let oversized=false;
      for(let page=1;page<=count;page++){
        const sheet=node("article","mail-merge-page"),background=node("img","mail-merge-template");
        const template=candidateTemplate||activeTemplate;
        background.src=template?.images[page-1]||`mail-merge/page-${page}.svg`;background.alt=`Wniosek PCPR Żywiec · strona ${page} z ${template?.count||7}`;
        if(preview)background.loading="lazy";sheet.append(background);
        for(const item of marks.filter(item=>item.page===page)){
          const fit=fitText(item.text,item.width,item.height,a.measure,item.fit);
          if(!fit){if(!preview)throw new Error("Tekst nie mieści się w oryginalnym polu wniosku.");oversized=true;continue;}
          const value=node("span","mail-merge-value",item.fit?.numberWidth?undefined:fit.text);
          if(item.fit?.numberWidth){
            const lines=fit.text.split("\n");
            lines.forEach((line,index)=>{
              const row=node("span","mail-merge-order-line");row.style.gridTemplateColumns=`${item.fit.numberWidth/PAGE.width*100}cqw minmax(0,1fr)`;
              row.append(node("span","mail-merge-order-index",`${index+1}. `),node("span","mail-merge-order-text",line.replace(/^\d+\.\s/u,"")));value.append(row);
              if(index<lines.length-1)value.append(node("span","mail-merge-order-break","\n"));
            });
          }
          Object.assign(value.style,{left:`${item.x/PAGE.width*100}%`,top:`${item.y/PAGE.height*100}%`,width:`${item.width/PAGE.width*100}%`,fontSize:`${fit.size/PAGE.width*100}cqw`});
          if(item.fit){value.classList.add("mail-merge-fitted-items");value.style.height=`${item.height/PAGE.height*100}%`;}
          if(item.checkbox)value.classList.add("mail-merge-locality-choice");
          if(["monthlyIncome","householdSize"].includes(item.field)){
            value.classList.add("mail-merge-filled-line");value.style.height=`${item.height/PAGE.height*100}%`;
          }
          sheet.append(value);
        }fragment.append(sheet);
      }
      if(preview)q("mailMergePreviewNotice").textContent=oversized?"Część tekstu jest za długa do oryginalnych pól. Skróć ją przed wydrukiem; zbyt długi tekst nie jest pokazywany w podglądzie.":"";
      return fragment;
    }
    function renderPreview() {
      clearTimeout(previewTimer);if(!authorized())return;
      updateAmounts();updateCertificateNotice();updateBankNotice();updateRequiredHints();
      orderNumberFields.forEach(updateOrderNumberNotice);
      const data=read();
      q("mailMergePreviewPages").replaceChildren(pages(data,true));
      updatePrintCompleteness(data);
      q("mailMergePreviewTitle").textContent=data.firstName?`Wniosek · ${data.firstName} ${data.surname}`:"Wniosek · pusty wzór";
    }
    function updatePrintCompleteness(data=read()) {
      const remaining=new Set(printIssues(data).map(error=>error.field)).size;
      q("mailMergeCompleteness").textContent=remaining?`Pola i potwierdzenia do sprawdzenia przed wydrukiem: ${remaining}.`:"Wniosek gotowy do wydruku.";
    }
    function changed() {if(!authorized() || busy)return;dirtyState();updateBirth();updateConditionalFields();updateAmounts();clearTimeout(previewTimer);previewTimer=setTimeout(renderPreview,180);}
    function setItemCount(value){
      if(!["1","2"].includes(value))return;
      if(value==="1"&&(fields.get("subject2").value||fields.get("orderNumber2").value)){
        if(!a.confirm("Usunąć drugi przedmiot i jego numer zlecenia z bieżącego wniosku?")){
          fields.get("itemCount").value="2";updateConditionalFields();return;
        }
        fields.get("subject2").value="";fields.get("orderNumber2").value="";
      }
      fields.get("itemCount").value=value;changed();renderPreview();
    }
    function reset() {
      correspondenceSequence++;correspondencePostal="";autoCorrespondencePostal="";
      q("mailMergeCorrespondenceChoices").replaceChildren();
      generation++;geoSequence++;postalSequence++;deferredPostal=false;editingId="";editingRevision=null;editingYear=0;newId="";writeRequest=null;autoPostal="";autoPostOffice="";addressPostal="";autoGender="";periodicDate="";
      fields.forEach(input=>{input.value="";if(input.type==="checkbox")input.checked=false;input.setCustomValidity("");input.removeAttribute("aria-invalid");});
      for(const input of disabilityChecks){input.checked=false;input.setCustomValidity("");}
      checklistPreviouslySaved=false;checklistValidationRequested=false;for(const input of checklist.values())input.checked=false;
      fields.get("personRole").value="applicant";fields.get("itemCount").value="1";
      fields.get("subject").value="Aparaty słuchowe";fields.get("sameAddress").checked=true;fields.get("paymentMode").value="transfer";updateConditionalFields();
      q("mailMergeMatches").replaceChildren();q("mailMergeGeoChoices").replaceChildren();q("mailMergeSearch").value="";q("mailMergePostalChoices").replaceChildren();
      q("mailMergeBatchPrintStatus").textContent="";
      q("mailMergeListActionStatus").textContent="";
      dirtyState(false);message("");updateAmounts();renderPreview();
    }
    function load(entry) {
      reset();editingId=entry.id;editingRevision=entry.revision;editingYear=Number(entry.application_year)||0;
      personal.forEach(key=>{fields.get(key).value=entry.data[key]||"";});fields.get("personRole").value||="applicant";
      for(const key of ["combinedDisability","disabilityCauseCount"])fields.get(key).value=entry.data[key]||"";
      const selected=selectedDisabilities(entry.data);for(const input of disabilityChecks)input.checked=selected.includes(input.value);
      for(const [key,input]of checklist)input.checked=entry.data.submissionChecklist?.[key]===true;
      checklistPreviouslySaved=[...checklist.values()].some(input=>input.checked);
      fields.get("disabilityType").value=selected[0]||"";
      fields.get("bankAccount").value=formatBankAccount(fields.get("bankAccount").value);
      fields.get("paymentMode").value=entry.data.paymentMode||"transfer";
      fields.get("sameAddress").checked=Boolean(entry.data.sameAddress);correspondencePostal=entry.data.correspondencePostal||"";rememberAddress(entry.data);
      fields.get("itemCount").value=entry.data.itemCount||((entry.data.subject2||entry.data.orderNumber2)?"2":"1");
      const updated=normalizeFields();addressPostal=fields.get("postal").value;updateBirth();updateConditionalFields();updateAmounts();dirtyState(updated);renderPreview();
    }
    async function resolveGeo() {
      if(!authorized())return;const city=fields.get("city").value.trim();if(!city)return;
      const sequence=++geoSequence,epoch=session,postal=fields.get("postal").value;
      let geo;try{geo=await getGeography();}catch(error){if(authorized()&&epoch===session&&sequence===geoSequence)message(error.message);return;}
      if(!authorized()||busy||epoch!==session||sequence!==geoSequence||city!==fields.get("city").value.trim()||postal!==fields.get("postal").value)return;
      const postalMatches=geographyPostalMatches(geo,fields.get("postal").value).filter(item=>normalize(item.city)===normalize(city));
      const matches=postalMatches.length?postalMatches:geographyMatches(geo,city),list=q("mailMergeGeoChoices");list.replaceChildren();
      const apply=item=>{
        let updated=false;
        for(const key of ["city","municipality","county","province"]){
          const value=key==="city"?a.city(item[key]):key==="county"&&item[key].includes("(")?item[key]:a.name(item[key]);
          if(fields.get(key).value!==value){fields.get(key).value=value;updated=true;}
        }
        const kind=item.kind === "miasto" ? "city" : item.kind === "wieś" ? "village" : "";
        if(fields.get("localityType").value!==kind){fields.get("localityType").value=kind;updated=true;}
        updated=updatePostOffice(a.city(item.postOffice||item.city))||updated;list.replaceChildren();addressChanged(updated);syncPostalFromCity();
      };
      if(matches.length===1)apply(matches[0]);
      else if(matches.length){
        for(const key of ["municipality","county","province","localityType"])fields.get(key).value="";
        matches.slice(0,30).forEach(item=>list.append(button(`${item.city} · ${item.municipality} · ${item.county} · ${item.province}`,()=>apply(item))));
        message("Wybierz właściwą gminę i powiat — nazwa miejscowości nie jest jednoznaczna.");
      }else message(geo.data.countyScope?"Uwaga: miejscowość nie występuje w słowniku powiatu żywieckiego. Sprawdź właściwy PCPR; adres możesz uzupełnić ręcznie.":"Brak dopasowania w słowniku. Uzupełnij gminę, powiat i województwo ręcznie.");
    }
    function renderRows() {
      const list=q("mailMergeQueue");list.replaceChildren();
      for(const entry of rows){
        const done=entry.submitted===true;
        const row=node("tr",done?"mail-merge-row-submitted":"mail-merge-row-pending");
        if(entry.id===editingId)row.classList.add("mail-merge-selected");
        const cell=node("td"),check=node("input","mail-merge-print-selection");check.type="checkbox";check.checked=entry.selected;check.disabled=busy;
        check.setAttribute("aria-label",`Wydrukuj: ${entry.data.firstName} ${entry.data.surname}`);
        check.addEventListener("change",()=>{if(authorized()&&!busy){entry.selected=check.checked;renderCount();}});cell.append(check);row.append(cell);
        const name=node("td"),label=node("strong","",`${entry.data.firstName} ${entry.data.middleName||""} ${entry.data.surname}`.replace(/\s+/gu," "));
        name.append(label);if(entry.pesel_tail)name.append(node("small","mail-merge-pesel",`PESEL: •••••••${entry.pesel_tail}`));row.append(name);
        const degrees={severe:"Znaczny",moderate:"Umiarkowany",mild:"Lekki",none:"Nie dotyczy"};
        const phoneCell=node("td"),phone=patientPhoneHref(entry.data.phone);
        if(phone){const link=node("a","mail-merge-phone-link",entry.data.phone);link.setAttribute("href",phone);phoneCell.append(link);}
        else phoneCell.textContent=entry.data.phone||"—";
        row.append(phoneCell);
        for(const text of [entry.data.city||"—",degrees[entry.data.degree]||"—"])row.append(node("td","",text));
        const itemsCell=node("td","mail-merge-list-items");
        for(const {subject,orderNumber}of applicationItems(entry.data)){
          if(!subject&&!orderNumber)continue;
          const item=node("div","mail-merge-list-item");
          if(subject)item.append(node("span","",subject));
          if(orderNumber)item.append(node("small","mail-merge-list-order",`Zlecenie NFZ: ${orderNumber}`));
          itemsCell.append(item);
        }
        if(!itemsCell.children.length)itemsCell.textContent="—";
        row.append(itemsCell);
        const submittedCell=node("td","mail-merge-submitted"),submitted=node("input","mail-merge-submitted-check");
        submitted.type="checkbox";submitted.checked=done;submitted.disabled=busy||schemaVersion<13;
        submitted.setAttribute("aria-label",`Złożono wniosek do PCPR: ${label.textContent}`);
        submitted.addEventListener("change",()=>saveSubmitted(entry,submitted));
        const date=done&&entry.submitted_date;
        const caption=node(date?"time":"span","mail-merge-submitted-caption",date?a.date(date):done?"Brak daty":"Do złożenia");
        if(date)caption.setAttribute("datetime",date);
        caption.id=`mailMergeSubmitted-${entry.id}`;submitted.setAttribute("aria-describedby",caption.id);
        const mark=node("div","mail-merge-submitted-mark");mark.append(submitted,caption);
        submittedCell.append(mark);row.append(submittedCell);
        const actions=node("td","mail-merge-actions");actions.append(button("Edytuj",()=>openEntry(entry)));
        if(schemaVersion>=15&&a.chooseCopyYear){const copy=button("Kopiuj",()=>copyEntry(entry));copy.title="Kopiuj dane osoby do wniosku na inny rok";actions.append(copy);}
        if(a.owner())actions.append(button("Usuń",()=>deleteEntry(entry),"ghost mail-merge-delete"));row.append(actions);list.append(row);
      }
      q("mailMergeEmpty").hidden=rows.length>0;renderCount();
      q("mailMergePrevious").disabled=busy||offset===0;q("mailMergeNext").disabled=busy||offset+rows.length>=total;
    }
    function renderCount(){q("mailMergeCount").textContent=`${total} osób · ${rows.filter(entry=>entry.selected).length} wybranych do wydruku${total>50?` · pozycje ${offset+1}–${offset+rows.length}`:""}`;}
    function selectedYear(){return Number(q("mailMergeYearFilter").value)||a.currentYear?.()||new Date().getFullYear();}
    async function refresh() {
      if(!authorized())return;const sequence=++readSequence,epoch=session;
      try{
        const args={p_query:q("mailMergeListSearch").value.trim(),p_offset:offset};
        const result=await rpc("satis_mail_merge_list",{...args,p_year:selectedYear()},true)||await rpc("satis_mail_merge_list",args);
        if(sequence!==readSequence||epoch!==session)return;
        ready=true;schemaVersion=Number(result.schemaVersion||1);const selected=new Set(rows.filter(row=>row.selected).map(row=>row.id));
        rows=result.rows.map(row=>({...row,selected:selected.has(row.id)}));total=Number(result.total);renderRows();
        q("mailMergeYearFilter").disabled=busy||schemaVersion<15;
        dirtyState(dirty);updateRequiredHints();
        q("mailMergeDatabaseStatus").textContent=schemaVersion>=15?"Zapis w bazie · dostęp dla SATIS i gabinetu"
          :schemaVersion===14?"Wybór roku i kopiowanie wymagają aktualnego pliku supabase-mail-merge.sql. Do tego czasu lista pokazuje wszystkie lata."
          :schemaVersion===13?"Zapis pola Niezdolność wymaga uruchomienia aktualnego pliku supabase-mail-merge.sql w Supabase."
          :schemaVersion===12?"Aby zapisywać datę złożenia, uruchom aktualny plik supabase-mail-merge.sql i kliknij Odśwież listę."
          :schemaVersion===11?"Aby zapisywać status złożenia wniosku, uruchom aktualny plik supabase-mail-merge.sql i kliknij Odśwież listę."
          :schemaVersion===10?"Aby wyświetlić numery zleceń w tabeli, uruchom aktualny plik supabase-mail-merge.sql i kliknij Odśwież listę."
          :"Nowe pola i numery zleceń w tabeli wymagają aktualizacji. Uruchom aktualny plik supabase-mail-merge.sql i kliknij Odśwież listę. Dotychczasowe wpisy pozostają bez zmian.";
        return true;
      }catch(error){if(authorized()&&sequence===readSequence){q("mailMergeDatabaseStatus").textContent=error.message;}}
    }
    async function saveSubmitted(entry,input) {
      const submitted=input.checked,revision=entry.revision;
      input.checked=entry.submitted===true;
      if(!authorized()||busy||schemaVersion<13||submitted===input.checked)return;
      const epoch=session,status=q("mailMergeListActionStatus");
      status.textContent="Zapisywanie statusu…";lock(true);
      try{
        const result=await rpc("satis_mail_merge_write",{p_request_id:a.id(),p_action:"SET_SUBMITTED",p_id:entry.id,p_expected_revision:revision,p_data:{submitted}});
        entry.revision=result.revision;entry.submitted=result.submitted;entry.submitted_date=result.submitted_date;
        if(editingId===entry.id&&editingRevision===revision)editingRevision=result.revision;
        const refreshed=await refresh();
        if(authorized()&&epoch===session){
          if(!refreshed)renderRows();
          status.textContent=submitted?"Oznaczono wniosek jako złożony.":"Cofnięto oznaczenie złożenia wniosku.";
        }
      }catch(error){
        if(authorized()&&epoch===session){
          status.textContent=error.message;await refresh();
        }
      }finally{if(authorized()&&epoch===session)lock(false);}
    }
    async function openEntry(entry) {
      if(dirty&&!a.confirm("Porzucić niezapisane zmiany i otworzyć wybraną osobę?"))return;
      lock(true);const epoch=session;
      try{const result=await rpc("satis_mail_merge_detail",{p_id:entry.id});load(result);renderRows();fields.get("firstName").focus();}
      catch(error){if(authorized()&&epoch===session)message(error.message);}finally{if(authorized()&&epoch===session)lock(false);}
    }
    async function copyEntry(entry) {
      const epoch=session,account=a.user();
      const year=await a.chooseCopyYear(Number(entry.application_year));
      if(!year||year===Number(entry.application_year)||!authorized()||busy||epoch!==session||account!==a.user())return;
      if(dirty&&!a.confirm("Porzucić niezapisane zmiany i przygotować kopię?"))return;
      let copied=false;
      lock(true);
      try{
        const source=await rpc("satis_mail_merge_detail",{p_id:entry.id});
        const sourceData=source.data;
        reset();editingYear=year;
        for(const key of ["personRole","firstName","middleName","surname","pesel","gender","province","county","municipality","city","localityType","street","house","flat","postal","postOffice","phone","email",...correspondenceFields]){
          if(sourceData[key])fields.get(key).value=sourceData[key];
        }
        fields.get("sameAddress").checked=sourceData.sameAddress!==false;
        normalizeFields();updateBirth();dirtyState();updateAmounts();renderRows();renderPreview();copied=true;
        message(`Kopia na rok ${year}. Sprawdź dane i zapisz nowy wniosek.`);
      }catch(error){if(authorized()&&epoch===session)message(error.message);}
      finally{if(authorized()&&epoch===session){lock(false);if(copied)fields.get("firstName").focus();}}
    }
    async function write(action,id,revision,data) {
      const fingerprint=JSON.stringify({action,id,revision,data});
      if(writeRequest?.fingerprint!==fingerprint)writeRequest={fingerprint,id:a.id()};
      return rpc("satis_mail_merge_write",{p_request_id:writeRequest.id,p_action:action,p_id:id,p_expected_revision:revision,p_data:data});
    }
    async function saveDraft(draft=false) {
      if(normalizeFields())dirtyState();
      if(fields.get("postal").value && !fields.get("city").value)syncCityFromPostal();else syncPostalFromCity();
      updateBirth();const data=read(),errors=issues(data,!draft);markIssues(errors);if(errors.length)return;
      lock(true);const epoch=session,wasEditing=Boolean(editingId),year=editingYear||selectedYear();
      try{
        const requiredSchema=data.incapacity?14:data.submissionChecklist?10:data.disabilityTypes||data.combinedDisability||data.disabilityCauseCount?9:data.disabilityType?8:correspondenceFields.some(key=>Boolean(data[key]))?7:6;
        if(schemaVersion<requiredSchema){await refresh();if(schemaVersion<requiredSchema){message("Przed zapisem nowych pól uruchom aktualny plik supabase-mail-merge.sql w Supabase, a następnie kliknij Odśwież listę.");return;}}
        newId||=a.id();const stored={...data};delete stored.birthDate;delete stored.role;
        if(schemaVersion<14)delete stored.incapacity;
        if(schemaVersion>=15&&(!editingId||editingYear))stored.applicationYear=year;
        const result=await write("SAVE",editingId||newId,editingRevision,stored);
        checklistPreviouslySaved=Boolean(Object.keys(data.submissionChecklist||{}).length);
        editingId=result.id;editingRevision=result.revision;editingYear=schemaVersion>=15?year:0;writeRequest=null;newId="";rememberAddress(data);dirtyState(false);renderPreview();
        if(editingYear)q("mailMergeYearFilter").value=String(editingYear);
        offset=0;q("mailMergeListSearch").value="";await refresh();
        if(authorized()&&epoch===session){
          const saved=draft?"Zapisano roboczo. Przed wydrukiem sprawdź kompletność pól.":wasEditing?"Zmiany zapisane w bazie.":"Osoba zapisana w bazie.";
          message(result.duplicatePesel?`${saved} Uwaga: ten sam PESEL występuje już w innym wpisie za ${year} rok.`:saved);
        }
      }catch(error){if(authorized()&&epoch===session)message(error.message);}finally{if(authorized()&&epoch===session)lock(false);}
    }
    async function deleteEntry(entry) {
      if(!authorized()||!a.owner())return;
      if(dirty && editingId===entry.id){message("Najpierw zapisz zmiany lub wybierz Nowa osoba, aby odrzucić edycję.");return;}
      if(!a.confirm("Trwale usunąć dane tej osoby z bazy PCPR Żywiec?"))return;
      lock(true);const epoch=session;
      try{await write("DELETE",entry.id,entry.revision,{});writeRequest=null;if(editingId===entry.id)reset();offset=0;await refresh();if(authorized())message("Osoba usunięta z bazy.");}
      catch(error){if(authorized()&&epoch===session)message(error.message);}finally{if(authorized()&&epoch===session)lock(false);}
    }
    async function print(mode="selected") {
      if(!authorized()||busy||printBusy||cleanupPrint)return;
      const report=mode==="selected"?text=>{q("mailMergeBatchPrintStatus").textContent=text;}:message;
      report("");
      if(candidateTemplate){report("Najpierw zatwierdź albo anuluj podgląd nowego wzoru PDF.");return;}
      const epoch=session,account=a.user(),count=printPages;printBusy=true;
      try{
        let documents=[];
        if(mode==="blank")documents=[{}];
        else if(mode==="current"){
          if(normalizeFields())dirtyState();updateBirth();const data=read();if(!validateCurrentPrint(data))return;documents=[data];
        }else{
          const selected=rows.filter(row=>row.selected);
          if(!selected.length){report("Zaznacz osoby w tabeli albo wybierz Drukuj wniosek pod formularzem.");return;}
          if(selected.length>25){report("Jednorazowo wybierz maksymalnie 25 osób do wydruku.");return;}
          if(dirty&&!a.confirm("Wydrukować zapisane dane z tabeli? Niezapisane zmiany w formularzu nie zostaną uwzględnione."))return;
          for(const entry of selected){
            const saved=await rpc("satis_mail_merge_detail",{p_id:entry.id}),data=enrich(saved.data),errors=printIssues(data);
            if(errors.length){report(`${data.firstName} ${data.surname}: ${[...new Set(errors.map(error=>error.text))].join(" ")}`);return;}documents.push(data);
          }
        }
        await document.fonts?.ready;if(!authorized()||epoch!==session||account!==a.user())return;
        const output=node("section");output.id="mailMergePrint";pendingPrint=output;
        documents.forEach(data=>output.append(pages(data,false,count)));document.body.append(output);
        try{await Promise.all([...output.querySelectorAll("img")].map(img=>img.decode()));}catch{throw new Error("Nie udało się wczytać wszystkich stron wzoru. Wydruk został wstrzymany.");}
        if(!authorized()||epoch!==session||account!==a.user()){output.remove();pendingPrint=null;return;}
        document.body.classList.add("mail-merge-print");
        const cleanup=()=>{output.remove();pendingPrint=null;document.body.classList.remove("mail-merge-print");a.window.removeEventListener("afterprint",cleanup);cleanupPrint=null;};
        cleanupPrint=cleanup;a.window.addEventListener("afterprint",cleanup,{once:true});await a.print(cleanup);
      }catch(error){pendingPrint?.remove();pendingPrint=null;cleanupPrint?.();if(authorized()&&epoch===session)report(error.message||"Nie udało się przygotować wydruku.");}finally{if(epoch===session)printBusy=false;}
    }
    const header=node("header","mail-merge-header");header.append(node("h2","","PCPR Żywiec"),node("p","document-form-note","Wniosek PCPR Żywiec · 7 stron. Dane opiekuna, pozostałe sekcje i podpisy uzupełnij osobno. Sprawdź właściwość urzędu dla miejsca zamieszkania."));
    const editor=node("form","mail-merge-editor");editor.noValidate=true;
    const toolbar=node("div","mail-merge-editor-toolbar"),editorTitle=node("h3");editorTitle.id="mailMergeEditorTitle";
    toolbar.append(editorTitle,button("Nowy wniosek",()=>{if(!dirty||a.confirm("Porzucić niezapisane zmiany?"))reset();}));editor.append(toolbar);
    const search=node("input","satis-private-search");search.id="mailMergeSearch";search.type="search";search.autocomplete="off";search.placeholder="Uzupełnij z historii lub PCPR P50 · imię i nazwisko…";
    const matches=node("div","mail-merge-matches");matches.id="mailMergeMatches";editor.append(search,matches);
    const sections=[
      ["Dane personalne","person",[["firstName","Imię *"],["middleName","Drugie imię (opcjonalnie)"],["surname","Nazwisko *"],["pesel","PESEL"],["birthDate","Data urodzenia z PESEL-u"],["gender","Płeć (z PESEL-u)",[["","Wybierz…"],["male","Mężczyzna"],["female","Kobieta"]]],["personRole","Dane dotyczą",[["applicant","Wnioskodawcy"],["ward","Podopiecznego / mocodawcy"]]]]],
      ["Adres zamieszkania","address",[["street","Ulica"],["house","Nr domu"],["flat","Nr lokalu (opcjonalnie)"],["postal","Kod pocztowy"],["city","Miejscowość"],["postOffice","Poczta"],["municipality","Gmina"],["county","Powiat"],["province","Województwo"],["localityType","Rodzaj miejscowości (GUS)",[["","Wybierz…"],["city","Miasto"],["village","Wieś"]]]]],
      ["Adres korespondencyjny","correspondence",[["correspondenceStreet","Ulica"],["correspondenceHouse","Nr domu"],["correspondenceFlat","Nr lokalu (opcjonalnie)"],["correspondencePostal","Kod pocztowy"],["correspondenceCity","Miejscowość"],["correspondencePostOffice","Poczta"],["correspondenceMunicipality","Gmina"],["correspondenceCounty","Powiat"],["correspondenceProvince","Województwo"]]],
      ["Kontakt","contact",[["phone","Telefon"],["email","E-mail (opcjonalnie)"]]],
      ["Wniosek i orzeczenie","certificate",[["degree","Stopień niepełnosprawności",[["","Wybierz…"],["severe","Znaczny"],["moderate","Umiarkowany"],["mild","Lekki"],["none","Nie dotyczy"]]],["invalidityGroup","Grupa inwalidzka",[["","Wybierz…"],["I","I grupa"],["II","II grupa"],["III","III grupa"],["none","Nie dotyczy"]]],["incapacity","Niezdolność (zgodnie z orzeczeniem)",[["","Wybierz…"],...incapacityOptions.map(([key,label])=>[key,label])]],["disabilityType","Rodzaj niepełnosprawności — wybierz wszystkie z orzeczenia",[["","Wybierz zgodnie z orzeczeniem…"],...disabilityTypes.map(([code,label])=>[code,`${code} — ${label}`])]],["combinedDisability","Niepełnosprawność sprzężona",[["","Wybierz…"],["yes","Tak"],["no","Nie"]]],["disabilityCauseCount","Liczba przyczyn (wg orzeczenia)",[["","Wybierz…"],["2","2 przyczyny"],["3","3 przyczyny"]]],["certificateNumber","Nr orzeczenia"],["certificateValidity","Ważność orzeczenia",[["","Wybierz…"],["indefinite","Bezterminowo"],["periodic","Do wskazanej daty"]]],["certificateUntil","Ważne do"]]],
      ["Dochód i gospodarstwo domowe","income",[["monthlyIncome","Średni miesięczny dochód netto na osobę (zł)"],["careHome","Pobyt w domu pomocy społecznej (DPS)",[["","Wybierz…"],["yes","Tak"],["no","Nie"],["unknown","Brak informacji"]]],["householdType","Gospodarstwo domowe",[["","Wybierz…"],["individual","Indywidualne"],["shared","Wspólne"]]],["householdSize","Liczba osób w gospodarstwie"]]],
      ["Przedmiot wniosku","subject",[["itemCount","Liczba przedmiotów",[["1","1 przedmiot"],["2","2 przedmioty"]]],["subject","Przedmiot wniosku 1 / nazwa produktu"],["orderNumber","Numer zlecenia NFZ 1"],["subject2","Przedmiot wniosku 2 / nazwa produktu"],["orderNumber2","Numer zlecenia NFZ 2"]]],
      ["Dofinansowanie","funding",[["cost","Całkowity koszt zakupu (zł)"],["nfz","Dofinansowanie NFZ (zł)"],["own","Udział własny przed dofinansowaniem PCPR (zł)"],["requested","Wnioskowana kwota PCPR (zł)"]]],
      ["Forma przekazania środków","bank",[["paymentMode","Sposób przekazania środków",[["transfer","Przelew na konto wnioskodawcy / osoby upoważnionej"],["cash","W kasie lub przekazem pocztowym"],["contractor","Konto wykonawcy z dowodu zakupu"]]],["bankOwner","Właściciel konta (imię i nazwisko)"],["bankName","Nazwa banku"],["bankAccount","Numer rachunku bankowego"]]]
    ];
    let addressSection;
    for(const [title,group,items]of sections){
      const section=node("fieldset",`mail-merge-fields mail-merge-group-${group}`);section.append(node("legend","",title));
      if(group==="correspondence"){section.id="mailMergeCorrespondence";section.hidden=true;}
      items.forEach(([key,title,options])=>{
        const itemCount=key==="itemCount",multiple=key==="disabilityType",choices=!itemCount&&!multiple?shortChoices(options):null;
        const label=node(itemCount||choices||multiple?"div":"label",multiple?"mail-merge-disabilities":itemCount?"mail-merge-item-count":choices?"mail-merge-choice-field":""),input=node(options&&!itemCount&&!choices&&!multiple?"select":"input");input.id=`merge${key}`;input.autocomplete="off";input.maxLength=["subject","orderNumber","subject2","orderNumber2"].includes(key)?1000:key==="firstName"?100:key==="surname"?160:240;
        if(itemCount||choices||multiple)input.type="hidden";
        else if(options)options.forEach(([value,text])=>{const option=node("option","",text);option.value=value;input.append(option);});
        else input.type=key==="phone"?"tel":key==="email"?"email":"text";
        if(key==="bankAccount"){input.inputMode="text";input.maxLength=40;input.setAttribute("aria-describedby","mailMergeBankWarning mailMergeBankHint");}
        if(key==="pesel"){input.inputMode="numeric";input.maxLength=11;}
        if(correspondenceFields.includes(key))input.dataset.personFormat=/House$|Flat$/u.test(key)?"upper":key.endsWith("Postal")?"postal":"name";
        if(["cost","nfz","requested","monthlyIncome","own"].includes(key))input.inputMode="decimal";
        if(key==="householdSize"){input.type="number";input.min="1";input.max="99";input.step="1";input.inputMode="numeric";}
        if(key==="certificateUntil"){input.setAttribute("data-date-picker","");a.bindDate(input);}
        if(["birthDate","own"].includes(key))input.readOnly=true;
        if(key==="own")input.title="Wyliczane automatycznie: całkowity koszt zakupu minus dofinansowanie NFZ, przed dofinansowaniem PCPR.";
        fields.set(key,input);labels.set(key,label);const caption=node("span","",title);label.append(caption,input);
        if(orderNumberFields.includes(key)){
          input.spellcheck=false;
          const notice=node("small","mail-merge-message");notice.id=`mailMergeOrderWarning-${key}`;notice.hidden=true;notice.setAttribute("role","status");
          input.setAttribute("aria-describedby",notice.id);label.append(notice);
        }
        if(multiple){
          caption.id="mailMergeDisabilityLabel";
          const controls=node("div","mail-merge-disability-options");controls.setAttribute("role","group");controls.setAttribute("aria-labelledby",caption.id);
          for(const [code,text]of disabilityTypes){
            const option=node("label","mail-merge-disability-option"),check=node("input");check.type="checkbox";check.value=code;check.id=`mergeDisability-${code}`;check.autocomplete="off";
            check.addEventListener("change",event=>{event.stopPropagation?.();if(!authorized()||busy)return;input.value=disabilityChecks.find(item=>item.checked)?.value||"";changed();renderPreview();});
            option.append(check,node("span","",`${code} — ${text}`));controls.append(option);disabilityChecks.push(check);
          }
          label.append(controls);
          const warning=node("p","mail-merge-certificate-warning mail-merge-certificate-soon");warning.id="mailMergeDisabilityWarning";warning.hidden=true;warning.setAttribute("role","status");label.append(warning);
        }
        if(itemCount){
          caption.id="mailMergeItemCountLabel";
          const controls=node("div","mail-merge-item-switch");controls.setAttribute("role","group");controls.setAttribute("aria-labelledby",caption.id);
          for(const count of [1,2]){
            const control=button(String(count),()=>setItemCount(String(count)),"mail-merge-item-option");control.id=`mailMergeItemCount${count}`;
            control.setAttribute("aria-label",count===1?"1 przedmiot":"2 przedmioty");controls.append(control);
          }
          label.append(controls);
        }
        if(choices){
          caption.id=`mailMergeChoiceLabel${key}`;
          const controls=node("div","mail-merge-choices"),radios=[];controls.setAttribute("role","radiogroup");controls.setAttribute("aria-labelledby",caption.id);
          for(const [value,text]of choices){
            const option=node("label","mail-merge-choice-option"),radio=node("input");radio.type="radio";radio.name=`mailMerge-${key}`;radio.value=value;radio.id=`mergeChoice-${key}-${value}`;radio.autocomplete="off";
            radio.addEventListener("input",event=>event.stopPropagation?.());
            radio.addEventListener("change",event=>{
              event.stopPropagation?.();if(!authorized()||busy||!radio.checked)return;
              input.value=value;input.setCustomValidity("");input.removeAttribute("aria-invalid");
              return input.dispatchEvent(new a.window.Event("change",{bubbles:true}));
            });
            option.append(radio,node("span","",text));controls.append(option);radios.push(radio);
          }
          choiceGroups.set(key,{group:controls,radios});label.append(controls);
        }
        const absent={flat:"Brak",street:"Nie dotyczy",correspondenceStreet:"Nie dotyczy",email:"Brak e-maila"}[key];
        if(absent){const blank=button(absent,()=>{input.value="-";input.setCustomValidity("");changed();renderPreview();},"mail-merge-absent");blank.setAttribute("aria-label",`${title}: ${absent}`);label.append(blank);}
        if(key==="bankAccount"){
          const warning=node("span","mail-merge-message");warning.id="mailMergeBankWarning";warning.hidden=true;warning.setAttribute("role","status");warning.setAttribute("aria-live","polite");label.append(warning);
        }
        if(key==="certificateUntil"){
          const warning=node("span","mail-merge-certificate-warning");warning.id="mailMergeCertificateWarning";warning.hidden=true;
          warning.setAttribute("role","status");warning.setAttribute("aria-live","polite");input.setAttribute("aria-describedby",warning.id);label.append(warning);
        }
        section.append(label);
      });
      if(group==="bank"){
        const contractorLabel=node("label","mail-merge-check mail-merge-contractor"),contractor=node("input");
        contractor.id="mailMergeContractorAccount";contractor.type="checkbox";
        contractor.addEventListener("change",()=>{
          if(!authorized()||busy)return;
          if(contractor.checked)fields.get("paymentMode").value="contractor";
          else if(fields.get("paymentMode").value==="contractor")fields.get("paymentMode").value="transfer";
          changed();renderPreview();
        });
        contractorLabel.append(contractor,node("span","","Konto wykonawcy podane na dowodzie zakupu usługi"));section.append(contractorLabel);
        const hint=node("p","document-form-note mail-merge-full","Sprawdzamy długość i sumę kontrolną polskiego rachunku. Nie potwierdza to istnienia konta ani jego właściciela. Inne formy płatności zależą od zasad PCPR.");hint.id="mailMergeBankHint";section.append(hint);
      }
      if(group==="correspondence"){const choices=node("div","mail-merge-matches mail-merge-full");choices.id="mailMergeCorrespondenceChoices";choices.setAttribute("aria-live","polite");section.append(choices);}
      if(group==="income")section.append(node("p","document-form-note mail-merge-full","Podaj dochód netto przypadający na jedną osobę, nie łączny dochód gospodarstwa. Kwota nie jest ponownie dzielona przez liczbę osób. Liczba osób obejmuje wnioskodawcę."));
      if(group==="address"){
        addressSection=section;
        for(const id of ["mailMergePostalChoices","mailMergeGeoChoices"]){const choices=node("div","mail-merge-matches mail-merge-full");choices.id=id;choices.setAttribute("aria-live","polite");section.append(choices);}
      }
      editor.append(section);
      if(group==="contact"){
        const checks=node("fieldset","mail-merge-fields mail-merge-submission");
        checks.append(node("legend","","Przed złożeniem wniosku"));
        for(const [key,text]of submissionChecks){
          const label=node("label","mail-merge-check mail-merge-submission-item"),input=node("input");
          input.type="checkbox";input.autocomplete="off";input.id=`mailMergeCheck-${key}`;checklist.set(key,input);
          input.addEventListener("input",event=>event.stopPropagation?.());
          input.addEventListener("change",event=>{
            event.stopPropagation?.();if(!authorized()||busy)return;
            dirtyState();updateSubmissionChecklist();updatePrintCompleteness();
          });
          label.append(input,node("span","",text));checks.append(label);
          if(key==="referralCallDone"){
            const dial=node("a","mail-merge-phone-link mail-merge-submission-phone","Zadzwoń do pacjenta");
            dial.id="mailMergeReferralCall";dial.hidden=true;checks.append(dial);
          }
        }
        const progress=node("p","document-form-note mail-merge-submission-progress");
        progress.id="mailMergeChecklistProgress";progress.setAttribute("role","status");
        checks.append(progress);editor.append(checks);
      }
    }
    const same=node("input");same.type="checkbox";same.id="mergeSameAddress";fields.set("sameAddress",same);
    const sameLabel=node("label","mail-merge-check mail-merge-full");sameLabel.append(same,node("span","","Adres korespondencyjny taki sam jak adres zamieszkania"));addressSection.append(sameLabel);
    const fundingNote=node("p","document-form-note");fundingNote.id="mailMergeFundingNote";editor.append(fundingNote);
    const own=node("p","document-form-note","Pozostanie po wnioskowanym dofinansowaniu PCPR: "),ownValue=node("strong");ownValue.id="mailMergeOwn";own.append(ownValue);
    const status=node("p","mail-merge-message");status.id="mailMergeMessage";status.setAttribute("role","status");status.setAttribute("aria-live","polite");
    const save=button("Zapisz",saveDraft,"mail-merge-save" );save.id="mailMergeSave";
    const completeness=node("p","document-form-note");completeness.id="mailMergeCompleteness";
    const printMode=node("div","mail-merge-actions mail-merge-print-mode");printMode.setAttribute("role","group");printMode.setAttribute("aria-label","Liczba stron wydruku");printMode.append(node("span","","Wydruk:"));
    for(const count of [5,7]){const control=button(`${count} stron`,()=>{if(count>(activeTemplate?.count||7))return;printPages=count;updatePrintMode();renderPreview();});control.id=`mailMergePrint${count}`;printMode.append(control);}
    const printNotice=node("p","mail-merge-message");printNotice.id="mailMergePrintNotice";
    function updatePrintMode(){
      const available=(candidateTemplate||activeTemplate)?.count||7;if(printPages>available)printPages=available;
      for(const count of [5,7]){q(`mailMergePrint${count}`).setAttribute("aria-pressed",String(printPages===count));q(`mailMergePrint${count}`).disabled=busy||count>available;}
      q("mailMergePrintNotice").textContent=printPages===5?available===7?"Wydruk stron 1–5 z oryginału. Pomija dalszą część oświadczenia, klauzulę informacyjną i wykaz załączników. Pełny wzór ma 7 stron.":"Wybrany wzór ma 5 stron. Sprawdź, czy zawiera wszystkie wymagane oświadczenia i załączniki.":"";
    }
    const actions=node("div","mail-merge-actions mail-merge-main-actions");actions.append(button("Zapisz roboczo",()=>saveDraft(true)),save,button("Sprawdź kompletność",()=>{normalizeFields();updateBirth();validateCurrentPrint(read());renderPreview();}),button("Drukuj wniosek / PDF",()=>print("current")),button("Drukuj pusty wzór",()=>print("blank")));
    editor.append(own,node("p","document-form-note","Zapisz roboczo — imię i nazwisko wystarczą. Wydruk wypełnionego wniosku wymaga uzupełnienia pól i zaznaczenia wszystkich pięciu punktów w sekcji Przed złożeniem wniosku."),completeness,status,printMode,printNotice,actions);
    const database=node("section","mail-merge-batch"),tools=node("div","mail-merge-list-tools"),listSearch=node("input");listSearch.id="mailMergeListSearch";listSearch.type="search";listSearch.autocomplete="off";listSearch.maxLength=160;listSearch.placeholder="Szukaj w bazie · osoba, telefon, PESEL, nr zlecenia, przedmiot…";
    const yearLabel=node("label","pcpr-year-filter"),yearFilter=node("select");yearFilter.id="mailMergeYearFilter";yearFilter.disabled=true;
    a.fillYears?.(yearFilter);yearLabel.append(node("span","","Rok"),yearFilter);
    yearFilter.addEventListener("change",()=>{clearTimeout(searchTimer);offset=0;rows=[];total=0;renderRows();dirtyState(dirty);void refresh();});
    tools.append(listSearch,yearLabel,button("Odśwież listę",()=>refresh()),button("Drukuj wybrane / PDF",()=>print()));
    const databaseStatus=node("p","document-form-note");databaseStatus.id="mailMergeDatabaseStatus";databaseStatus.setAttribute("role","status");
    const batchPrintStatus=node("p","mail-merge-message");batchPrintStatus.id="mailMergeBatchPrintStatus";batchPrintStatus.setAttribute("role","status");
    const listActionStatus=node("p","document-form-note mail-merge-list-status");listActionStatus.id="mailMergeListActionStatus";listActionStatus.setAttribute("role","status");
    const count=node("p","document-form-note");count.id="mailMergeCount";
    const table=node("table","mail-merge-table"),thead=node("thead"),row=node("tr");
    ["Wybierz","Osoba","Telefon","Miejscowość","Stopień","Przedmiot / zlecenie NFZ","Złożono wniosek","Akcje"].forEach(text=>{const cell=node("th",text==="Złożono wniosek"?"mail-merge-submitted":"",text);cell.scope="col";row.append(cell);});thead.append(row);
    const body=node("tbody");body.id="mailMergeQueue";table.append(thead,body);const scroll=node("div","mail-merge-table-scroll");scroll.append(table);
    const empty=node("p","document-form-note","Brak zapisanych osób dla wybranego roku i wyszukiwania.");empty.id="mailMergeEmpty";
    const paging=node("div","mail-merge-actions"),previous=button("Poprzednie",()=>{offset=Math.max(0,offset-50);return refresh();}),next=button("Następne",()=>{offset+=50;return refresh();});previous.id="mailMergePrevious";next.id="mailMergeNext";paging.append(previous,next);
    database.append(node("h3","","Baza osób"),tools,databaseStatus,batchPrintStatus,listActionStatus,count,scroll,empty,paging);
    const preview=node("section","mail-merge-preview"),previewTitle=node("h3");previewTitle.id="mailMergePreviewTitle";
    const previewNotice=node("p","mail-merge-message");previewNotice.id="mailMergePreviewNotice";
    const previewPages=node("div","mail-merge-preview-pages");previewPages.id="mailMergePreviewPages";preview.append(previewTitle,previewNotice,previewPages);
    const templatePanel=node("details","mail-merge-template-settings");templatePanel.append(node("summary","","Zmień wzór PDF"));
    templatePanel.append(node("p","document-form-note","Wybierz pusty PDF, 5 lub 7 stron A4, z takim samym układem pól. Importowany wzór działa tylko w tej sesji na tym komputerze. Plik nie jest wysyłany na serwer. Zmieniony układ wymaga osobnego dopasowania."));
    const templateFile=node("input");templateFile.id="mailMergeTemplateFile";templateFile.type="file";templateFile.accept=".pdf,application/pdf";templateFile.setAttribute("aria-label","Nowy pusty wzór PDF PCPR Żywiec");
    const templateStatus=node("p","document-form-note");templateStatus.id="mailMergeTemplateStatus";templateStatus.setAttribute("role","status");
    const reviewLine=node("label","mail-merge-check");reviewLine.id="mailMergeTemplateReview";
    const review=node("input");review.id="mailMergeTemplateConfirm";review.type="checkbox";
    reviewLine.append(review,node("span","","PDF nie zawiera danych osoby. Sprawdzono podgląd wszystkich stron i zgodność położenia wpisanych danych z polami nowego wzoru."));
    const templateActions=node("div","mail-merge-actions");
    const applyTemplate=button("Zastosuj wzór",()=>{
      if(!a.owner()||!candidateTemplate||!review.checked)return;
      activeTemplate?.dispose();activeTemplate=candidateTemplate;candidateTemplate=null;review.checked=false;updateTemplateControls();updatePrintMode();renderPreview();message("Nowy wzór aktywny w tej sesji. Dane osób nie zostały zmienione.");
    });applyTemplate.id="mailMergeTemplateApply";
    let previousPrintPages=7;
    const cancelTemplate=button("Anuluj podgląd wzoru",()=>{if(!a.owner())return;candidateTemplate?.dispose();candidateTemplate=null;review.checked=false;printPages=Math.min(previousPrintPages,activeTemplate?.count||7);updateTemplateControls();updatePrintMode();renderPreview();});cancelTemplate.id="mailMergeTemplateCancel";
    const restoreTemplate=button("Przywróć oryginalny wzór",()=>{
      if(!a.owner())return;
      if(!a.confirm("Przywrócić oryginalny wzór? Dane wpisane do wniosku pozostaną bez zmian."))return;
      candidateTemplate?.dispose();activeTemplate?.dispose();candidateTemplate=null;activeTemplate=null;review.checked=false;templateFile.value="";printPages=7;updateTemplateControls();updatePrintMode();renderPreview();
    });restoreTemplate.id="mailMergeTemplateRestore";
    templateActions.append(applyTemplate,cancelTemplate,restoreTemplate);templatePanel.append(templateFile,templateStatus,reviewLine,templateActions);
    const cancelImport=node("button","reset-filters-btn","Anuluj import");cancelImport.type="button";
    cancelImport.addEventListener("click",()=>{if(authorized()&&a.owner())templateImportController?.abort();});templatePanel.append(cancelImport);
    function updateTemplateControls(){
      templatePanel.hidden=!a.owner();
      cancelImport.hidden=!templateImportController;cancelImport.disabled=!authorized()||!templateImportController;
      reviewLine.hidden=!candidateTemplate;review.disabled=busy||!a.owner();
      applyTemplate.disabled=busy||!a.owner()||!candidateTemplate||!review.checked;cancelTemplate.disabled=busy||!a.owner()||!candidateTemplate;restoreTemplate.disabled=busy||!a.owner()||!(activeTemplate||candidateTemplate);templateFile.disabled=busy||!a.owner();
      if(!templateImportController)templateStatus.textContent=candidateTemplate?`Podgląd do zatwierdzenia: ${candidateTemplate.name}`:activeTemplate?`Aktywny w tej sesji: ${activeTemplate.name}`:"Oryginalny wzór PCPR Żywiec · 7 stron";
    }
    review.addEventListener("change",updateTemplateControls);
    templateFile.addEventListener("change",async()=>{
      if(!authorized()||!a.owner()||busy||!templateFile.files?.length)return;
      const file=templateFile.files[0],epoch=session,controller=new AbortController();templateImportController=controller;lock(true);
      try{
        templateStatus.textContent="Sprawdzanie pustego wzoru PDF…";
        const parsed=await a.importTemplate(file,{document,signal:controller.signal,progress:text=>{if(authorized()&&epoch===session)templateStatus.textContent=text;}});
        if(!authorized()||!a.owner()||epoch!==session){parsed.dispose();return;}
        candidateTemplate?.dispose();candidateTemplate=parsed;previousPrintPages=printPages;review.checked=false;updatePrintMode();renderPreview();
        message("Sprawdź podgląd wszystkich stron poniżej. Wydruk nowego wzoru będzie możliwy dopiero po potwierdzeniu zgodności pól.");
      }catch(error){if(authorized()&&epoch===session)message(error.message||"Nie udało się wczytać wzoru. Poprzedni wzór pozostaje bez zmian.");}
      finally{if(authorized()&&epoch===session){templateImportController=null;templateFile.value="";lock(false);}}
    });

    host.replaceChildren(header,templatePanel,editor,database,preview);updatePrintMode();reset();renderRows();
    editor.addEventListener("submit",event=>{event.preventDefault();if(authorized()&&!busy)void saveDraft();});
    editor.addEventListener("input",changed);editor.addEventListener("change",changed);
    for(const key of labels.keys())for(const event of ["input","change"])fields.get(key).addEventListener(event,updateRequiredHints);
    for(const key of ["firstName","middleName","surname"]){
      const input=fields.get(key);
      const formatName=event=>{
        if(!authorized()||busy||event.isComposing)return;
        const before=input.value,start=input.selectionStart,end=input.selectionEnd,direction=input.selectionDirection;
        const capitalize=value=>value.replace(/\S+/gu,word=>a.name(word));
        const formatted=capitalize(before);if(formatted===before)return;
        input.value=formatted;
        if(typeof start==="number"&&typeof end==="number"&&input.setSelectionRange)
          input.setSelectionRange(capitalize(before.slice(0,start)).length,capitalize(before.slice(0,end)).length,direction);
      };
      input.addEventListener("input",formatName);input.addEventListener("compositionend",formatName);
    }
    const phoneInput=fields.get("phone");
    const formatPhone=event=>{
      if(!authorized()||busy||event.isComposing)return;
      const before=phoneInput.value,start=phoneInput.selectionStart,end=phoneInput.selectionEnd,direction=phoneInput.selectionDirection;
      const formatted=a.phone(before);if(formatted===before)return;
      phoneInput.value=formatted;
      if(typeof start!=="number"||typeof end!=="number"||!phoneInput.setSelectionRange)return;
      const digits=before.replace(/\D/gu,""),outputDigits=formatted.replace(/\D/gu,"");
      const prefix=Math.max(0,digits.indexOf(outputDigits));
      const position=offset=>{
        const count=Math.max(0,before.slice(0,offset).replace(/\D/gu,"").length-prefix);
        if(!count)return 0;
        let index=0,seen=0;while(index<formatted.length&&seen<count){if(/\d/u.test(formatted[index]))seen++;index++;}return index;
      };
      let from=position(start),to=position(end);
      if(start===end&&event.inputType==="deleteContentForward"&&formatted[from]===" ")from=to=from+1;
      phoneInput.setSelectionRange(from,to,direction);
    };
    phoneInput.addEventListener("input",formatPhone);phoneInput.addEventListener("compositionend",formatPhone);
    for(const key of uppercaseFields)fields.get(key).addEventListener("input",()=>{
      const input=fields.get(key),start=input.selectionStart,end=input.selectionEnd,before=input.value;input.value=before.toLocaleUpperCase("pl-PL");
      if(typeof start==="number" && input.setSelectionRange)input.setSelectionRange(before.slice(0,start).toLocaleUpperCase("pl-PL").length,before.slice(0,end).toLocaleUpperCase("pl-PL").length);
    });
    for(const key of orderNumberFields){
      const input=fields.get(key);
      input.addEventListener("input",()=>updateOrderNumberNotice(key));
      input.addEventListener("blur",()=>{
        const canonical=parseNfzOrderNumber(input.value);
        if(canonical&&canonical!==input.value){input.value=canonical;changed();renderPreview();}
        else updateOrderNumberNotice(key);
      });
    }
    for(const event of ["input","change","blur"])fields.get("certificateUntil").addEventListener(event,updateCertificateNotice);
    fields.get("combinedDisability").addEventListener("change",()=>{changed();renderPreview();});
    fields.get("certificateValidity").addEventListener("change",()=>{updateConditionalFields(true);changed();renderPreview();});
    fields.get("householdType").addEventListener("change",()=>{
      if(!authorized()||busy)return;
      if(fields.get("householdType").value==="individual"){
        const size=fields.get("householdSize");size.value="1";size.setCustomValidity("");size.removeAttribute("aria-invalid");
      }
      changed();renderPreview();
    });
    fields.get("sameAddress").addEventListener("change",()=>{
      correspondenceSequence++;q("mailMergeCorrespondenceChoices").replaceChildren();changed();renderPreview();
      if(!fields.get("sameAddress").checked&&fields.get("correspondencePostal").value)return syncCorrespondenceAddress();
    });
    for(const key of correspondenceFields)fields.get(key).addEventListener("blur",()=>{
      if(!authorized()||busy)return;addressChanged(normalizeFields());renderPreview();
      if(key==="correspondenceCity"||key==="correspondenceStreet")return syncCorrespondenceAddress("city");
    });
    fields.get("correspondencePostal").addEventListener("input",()=>{
      const input=fields.get("correspondencePostal");input.value=a.postal(input.value);autoCorrespondencePostal="";return syncCorrespondenceAddress();
    });
    fields.get("correspondenceCity").addEventListener("input",()=>{
      correspondenceSequence++;for(const key of ["correspondencePostOffice","correspondenceMunicipality","correspondenceCounty","correspondenceProvince"])fields.get(key).value="";
      q("mailMergeCorrespondenceChoices").replaceChildren();
      if(autoCorrespondencePostal&&fields.get("correspondencePostal").value===autoCorrespondencePostal){fields.get("correspondencePostal").value="";autoCorrespondencePostal="";}
    });
    fields.get("paymentMode").addEventListener("change",()=>{changed();renderPreview();});
    fields.get("bankAccount").addEventListener("input",()=>{
      const input=fields.get("bankAccount"),before=input.value,caret=input.selectionStart;
      const digits=typeof caret==="number"?before.slice(0,caret).replace(/\D/gu,"").length:null;
      input.value=formatBankAccount(before);
      if(digits!==null&&input.setSelectionRange){let position=0,count=0;while(position<input.value.length&&count<digits){if(/\d/u.test(input.value[position]))count++;position++;}input.setSelectionRange(position,position);}
      updateBankNotice();updateRequiredHints();
    });
    fields.get("bankAccount").addEventListener("blur",()=>{updateBankNotice();renderPreview();});
    fields.get("itemCount").addEventListener("change",()=>setItemCount(fields.get("itemCount").value));
    fields.get("city").addEventListener("input",()=>{
      postalSequence++;clearRegion();updatePostOffice("",true);q("mailMergePostalChoices").replaceChildren();
      if(autoPostal && fields.get("postal").value===autoPostal){fields.get("postal").value="";autoPostal="";}
    });
    const formatContact=()=>{if(!authorized()||busy)return;addressChanged(normalizeFields());renderPreview();};
    for(const key of ["firstName","middleName","surname","street","city","house","flat","postOffice","municipality","county","province","phone","bankOwner","bankName"])fields.get(key).addEventListener("blur",()=>{
      formatContact();if(["street","city"].includes(key)){syncPostalFromCity();return resolveGeo();}
    });
    fields.get("postal").addEventListener("input",()=>{
      const input=fields.get("postal"),before=input.value,caret=input.selectionStart,digits=typeof caret==="number"?before.slice(0,caret).replace(/\D/gu,"").length:null;
      input.value=a.postal(before);autoPostal="";
      if(digits!==null && input.setSelectionRange){let position=0,count=0;while(position<input.value.length && count<digits){if(/\d/u.test(input.value[position]))count++;position++;}input.setSelectionRange(position,position);}
      return syncCityFromPostal();
    });
    fields.get("postal").addEventListener("blur",async()=>{formatContact();await syncCityFromPostal();await resolveGeo();});
    search.addEventListener("input",()=>{
      matches.replaceChildren();if(!authorized()||busy||search.value.trim().length<2)return;
      a.contacts(search.value).slice(0,8).forEach(entry=>matches.append(button([entry.customer,entry.source==="PCPR / MOPS"&&entry.place?`PCPR · ${entry.place}`:"",entry.phone,entry.address,entry.document?`Dokument: •••• ${entry.document.slice(-4)}`:""].filter(Boolean).join(" · "),()=>{
        if(dirty&&!a.confirm("Wczytać osobę z historii i odrzucić niezapisane dane?"))return;
        reset();search.value=entry.customer;const parts=entry.addressParts||a.address(entry.address||"");
        for(const [key,value]of Object.entries({...splitName(entry.customer),phone:entry.phone||"",city:parts.city||"",postal:parts.postalCode||""}))fields.get(key).value=value;
        const street=String(parts.street||"").replace(/^(?:ul\.|al\.)\s*/iu,""),parsed=street.match(/^(.*?)\s+(\d+[\p{L}]?)(?:\/(\d+[\p{L}]?))?$/u);
        fields.get("street").value=parsed?.[1]||street;fields.get("house").value=parsed?.[2]||"";fields.get("flat").value=parsed?.[3]||"";
        fields.get("pesel").value=a.validPesel(entry.document)?entry.document:"";normalizeFields();changed();syncPostalFromCity();void resolveGeo();renderPreview();message("Sprawdź podział imion i nazwiska oraz dane osoby przed zapisem.");
      })));
    });
    listSearch.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;void refresh();},250);});
    a.window.addEventListener("beforeunload",event=>{if(authorized()&&dirty){event.preventDefault();event.returnValue="";}});
    document.fonts?.ready.then(()=>{if(authorized())renderPreview();});
    return {open(){if(!authorized()){this.clear();return false;}host.hidden=false;updateTemplateControls();renderRows();if(!ready)void refresh();renderPreview();return true;},
      clear(){session++;generation++;readSequence++;geoSequence++;clearTimeout(searchTimer);clearTimeout(previewTimer);pendingPrint?.remove();pendingPrint=null;cleanupPrint?.();printBusy=false;rows=[];total=0;offset=0;ready=false;schemaVersion=0;templateImportController?.abort();templateImportController=null;activeTemplate?.dispose();candidateTemplate?.dispose();activeTemplate=null;candidateTemplate=null;q("mailMergeTemplateFile").value="";q("mailMergeTemplateConfirm").checked=false;updateTemplateControls();printPages=7;updatePrintMode();addressHistory.clear();a.fillYears?.(yearFilter);reset();q("mailMergePreviewPages").replaceChildren();q("mailMergeListSearch").value="";q("mailMergeDatabaseStatus").textContent="";renderRows();lock(false);host.hidden=true;},
      queue:()=>authorized()?rows.map(row=>({...row,data:{...row.data}})):[]};
  }
  return {PAGE,normalize,shortChoices,bankDigits,validBankAccount,formatBankAccount,parseMoney,amounts,certificateExpiry,splitName,geographyIndex,geographyMatches,geographyPostalMatches,sharedGeography,validate,draftValidate,placements,applicationItems,fitText,create};
});
