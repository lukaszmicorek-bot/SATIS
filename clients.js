(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SatisClients = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const normalized = value => String(value || "").toLocaleLowerCase("pl-PL").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/\s+/g, " ").trim();
  const phoneKey = value => {
    const digits = String(value || "").replace(/\D/g, "");
    if (digits.length === 13 && digits.startsWith("0048")) return digits.slice(4);
    return digits.length === 11 && digits.startsWith("48") ? digits.slice(2) : digits;
  };
  function postalCities(code, entries, knownCity = "") {
    if (!/^\d{2}-\d{3}$/.test(code)) return [];
    if (knownCity) return [knownCity];
    const cities = new Map();
    for (const entry of entries) if (entry.postalCode === code && entry.city) cities.set(normalized(entry.city), entry.city);
    return [...cities.values()].sort((x, y) => x.localeCompare(y, "pl"));
  }
  const sourceKey = row => `${row.type}:${row.id}`;
  const visitLabels = { PLANNED: "Zaplanowana", COMPLETED: "Odbyta", CANCELLED: "Anulowana", MISSED: "Nieobecność" };
  function parsePrice(value) {
    const text=String(value??"").replace(/\s/g,"").replace(",",".");
    if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(text) || Number(text)>=10000000000)throw new Error("Podaj cenę brutto w zł, np. 150,00. Usługa bezpłatna: 0.");
    return Math.round(Number(text)*100)/100;
  }
  const priceLabel=value=>value===null || value===undefined?"Cena nieustalona":new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"}).format(Number(value));
  function nonworkingDay(day, holiday) {
    return Boolean(holiday?.(day) || [0,6].includes(new Date(`${day}T12:00:00`).getDay()));
  }
  function sourceIndex(rows) {
    const byName = new Map(), byKey = new Map();
    for (const row of rows) {
      const key = normalized(row.name);
      if (!key || !row.id) continue;
      byKey.set(sourceKey(row), row);
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(row);
    }
    return { byName, byKey };
  }
  function suggestions(index, query = "") {
    const tokens = normalized(query).split(" ").filter(Boolean);
    return [...index.byName.values()].filter(rows => tokens.every(token => normalized(rows.map(row =>
      [row.name, row.phone, row.model, row.serial, row.number].join(" ")).join(" ")).includes(token)))
      .map(rows => {
        const sorted = [...rows].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
        const phones = [...new Set(rows.map(row => phoneKey(row.phone)).filter(Boolean))];
        const addresses = [...new Set(rows.map(row => row.address).filter(Boolean))];
        return {name: sorted[0].name, rows: sorted, phone: phones.length === 1 ? phones[0] : "",
          address: addresses.length === 1 ? addresses[0] : "", ambiguous: phones.length > 1 || addresses.length > 1,
          location: sorted[0].location || "P63"};
      }).sort((a, b) => a.name.localeCompare(b.name, "pl"));
  }
  function linkedTimeline(index, links) {
    return links.map(link => index.byKey.get(`${link.source_type}:${link.source_id}`)).filter(Boolean)
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  }
  function visitEvents(visits, from, to) {
    return visits.filter(visit => {
      const date = new Date(visit.starts_at);
      const local = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      return Number.isFinite(date.getTime()) && local >= from && local <= to;
    }).map(visit => ({...visit, localDate: localInput(visit.starts_at).slice(0, 10)}));
  }
  function localInput(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  function visitStart(day, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Podaj prawidłowy dzień i godzinę wizyty.");
    const value = `${day}T${time}`, date = new Date(value);
    if (!Number.isFinite(date.getTime()) || localInput(date) !== value) throw new Error("Podaj prawidłowy dzień i godzinę wizyty.");
    return date.toISOString();
  }
  function shiftDay(day, amount) {
    const date = new Date(`${day}T12:00:00`);
    date.setDate(date.getDate() + amount);
    return localInput(date).slice(0, 10);
  }
  function scheduleRange(view, anchor) {
    const date = new Date(`${anchor}T12:00:00`);
    if (!Number.isFinite(date.getTime()) || localInput(date).slice(0,10)!==anchor) throw new Error("Nieprawidłowa data harmonogramu.");
    let start = anchor, count = view === "three" ? 3 : view === "week" ? 7 : 1;
    if (view === "week") start = shiftDay(anchor, -((date.getDay() + 6) % 7));
    if (view === "month") {
      const first = `${anchor.slice(0,7)}-01`, firstDate = new Date(`${first}T12:00:00`);
      start = shiftDay(first, -((firstDate.getDay() + 6) % 7)); count = 42;
    }
    return {start, end:shiftDay(start,count-1), days:Array.from({length:count},(_,i)=>shiftDay(start,i))};
  }
  function scheduleDayVisits(visits, day, location = "") {
    const midnight = new Date(`${day}T00:00:00`), next = new Date(`${shiftDay(day,1)}T00:00:00`);
    const parts = [];
    for (const visit of visits) {
      if ((location && visit.location !== location) || (visit.status && visit.status !== "PLANNED")) continue;
      const start = new Date(visit.starts_at), duration = Number(visit.duration_minutes), end = new Date(start.getTime()+duration*60000);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(duration) || duration <= 0 || end <= midnight || start >= next) continue;
      const startMinute = start < midnight ? 0 : start.getHours()*60+start.getMinutes();
      const endMinute = end >= next ? 1440 : end.getHours()*60+end.getMinutes();
      if (endMinute <= startMinute) continue;
      parts.push({visit,startMinute,endMinute,lane:0,lanes:1});
    }
    parts.sort((x,y)=>x.startMinute-y.startMinute || x.endMinute-y.endMinute || String(x.visit.id).localeCompare(String(y.visit.id)));
    let ends=[],group=[],groupEnd=-1;
    const finish = () => {for(const item of group)item.lanes=ends.length;};
    for(const item of parts) {
      if(item.startMinute>=groupEnd){finish();ends=[];group=[];groupEnd=-1;}
      let lane=ends.findIndex(end=>end<=item.startMinute);
      if(lane<0)lane=ends.length;
      ends[lane]=item.endMinute;item.lane=lane;group.push(item);groupEnd=Math.max(groupEnd,item.endMinute);
    }
    finish();return parts;
  }
  function openingForDay(hours,location,day) {
    const entry=hours.find(item=>item.location===location);
    return entry?.days?.[(new Date(`${day}T12:00:00`).getDay()+6)%7] || null;
  }
  function resizedDuration(duration,delta,scale=1.5) {return Math.max(5,Math.min(240,Math.round((duration+delta/scale)/5)*5));}
  function selectedTimeRange(anchor,current,from,to) {
    const snap=value=>Math.max(from,Math.min(to-15,Math.floor(value/15)*15));
    anchor=snap(anchor);current=snap(current);
    return current<anchor?{start:Math.max(current,anchor+15-240),end:anchor+15}
      :{start:anchor,end:Math.min(current+15,anchor+240,to)};
  }
  function profilePayload(form, person, street, city) {
    const name = person(form.name.trim()), phone = phoneKey(form.phone);
    if (name.split(/\s+/).length < 2 || name.length > 160) throw new Error("Wpisz imię i nazwisko klienta.");
    if (phone && !/^\d{9}$/.test(phone)) throw new Error("Wpisz prawidłowy numer telefonu (9 cyfr).");
    if (form.postal && !/^\d{2}-\d{3}$/.test(form.postal)) throw new Error("Kod pocztowy: 00-000.");
    return {full_name: name, phone, street: street(form.street), postal_code: form.postal, city: city(form.city), location: form.location, archived: Boolean(form.archived)};
  }
  function create(a) {
    const d = a.document, q = id => d.getElementById(id);
    const requiredIds = ["clientsNotebook","clientsMessage","clientsSearch","clientsArchived","clientsRefresh","clientsMore","clientsNew","clientsForm",
      "clientsList","clientsCount","clientsListEmpty","clientsSuggestions","clientsSuggestionsSection","clientsCard","clientsCardTitle",
      "clientName","clientPhone","clientStreet","clientPostal","clientCity","clientLocation","clientArchive","clientDelete","clientIdentityWarning",
      "clientActivitySection","clientActivityEditor","clientActivityKind","clientActivityTitle","clientActivityNote","clientVisitFields","clientVisitDate","clientVisitTime",
      "clientVisitDuration","clientVisitLocation","clientVisitStatus","clientAddVisit","clientAddNote","clientCancelActivity","clientSourceSection",
      "clientCandidates","clientCandidatesEmpty","clientCandidatesCount","clientHistory","clientTimelineFilters","clientOperations",
      "clientsReminderBtn","clientsPlaceFilter","clientsVisitList","clientsVisitsEmpty","clientAddressHint","clientCitySuggestions"];
    requiredIds.push("clientsSchedule","clientsScheduleViews","clientsScheduleDate","clientsSchedulePlaces","clientsSchedulePrev","clientsScheduleToday","clientsScheduleNext","clientsScheduleTitle","clientsScheduleNotice",
      "clientVisitService","clientVisitPrice","clientsServicePrice","clientsScheduleSettingsNotice","clientsOpeningForm","clientsOpeningPlace","clientsOpeningRows","clientsOpeningHint",
      "clientsServiceForm","clientsServiceName","clientsServiceDuration","clientsServiceDay","clientsServiceWeek","clientsServiceMonth","clientsServiceYear","clientsServiceEnabled","clientsServiceNew","clientsServiceList");
    requiredIds.push("clientsBookingDialog","clientsBookingClose","clientsBookingForm","clientsBookingSummary","clientsBookingSearch","clientsBookingResults","clientsBookingClient","clientsBookingService","clientsBookingPrice","clientsBookingFrom","clientsBookingTo","clientsBookingDuration","clientsBookingMessage","clientsBookingSave");
    requiredIds.push("clientsBookingFromOptions","clientsBookingToOptions");
    if (requiredIds.some(id=>!q(id))) throw new Error("Widok Klientów wymaga odświeżenia strony.");
    let index = sourceIndex([]), sourceRows = null, generation = 0, listSequence = 0, detailSequence = 0, visitSequence = 0;
    let profiles = [], total = 0, detail = null, visits = [], operations = new Map();
    let busy = false, loaded = false, missingSchema = false, editingActivity = null, newProfileId = "", activityId = "", searchTimer, pollTimer;
    let clientLocation = "", timelineKind = "all", profileDirty = false, activityDirty = false, autoCity = "", autoPostal = "", sourcesUnavailable = false;
    let sourceSearchMissing = false, selectedSources = new Set(), clientWorkFilter = "", cardPanel = "case";
    let clientDecisionFilter = "", clientNfzFilter = "";
    const sourceSearchWarning = "Wyszukiwanie kart po modelu i numerze seryjnym oraz filtry spraw wymagają uruchomienia supabase-clients-audit.sql. Nadal możesz szukać po nazwisku i telefonie.";
    let scheduleView="week",scheduleAnchor=a.today?.()||localInput(new Date()).slice(0,10),scheduleLocation=a.station(),visitsLoaded=false,visitsFetchedAt="";
    let scheduleConfig={hours:[],services:[]},scheduleReady=false,editingService=null,newServiceId="",resizeDrag=null,hoursDirty=false,serviceDirty=false,hoursRevision=null,hoursPlace=a.station();
    let booking=null,bookingSearchTimer,bookingSequence=0,slotDrag=null;
    const discard = () => !(profileDirty || activityDirty || journey?.dirty()) || a.confirm("Porzucić niezapisane zmiany na karcie klienta?");
    function unsaved(includeJourney = true) {
      if (!profileDirty && !activityDirty && !(includeJourney && journey?.dirty())) return false;
      notify("Zapisz lub anuluj edycję przed zmianą powiązań.", true); return true;
    }
    const allowed = () => a.owner() && Boolean(a.user());
    const journey = a.journey?.create({host:q("clientJourney"),document:d,allowed,
      today:a.today,id:a.id,setDate:a.setDate,iso:a.isoDate,date:a.date,dateTime:a.dateTime,confirm:a.confirm,bindDate:a.bindDate,
      rpc,devices:(profile,links)=>a.availableDevices?.(profile,links)||[],context:journeyContext,
      changed:()=>{if(q("clientsMessage").textContent==="Poczekaj na zakończenie zapisu.")notify("");},
      canNavigate:()=>!unsaved(false),beforeNavigate:()=>closeCard(false),openForm:(kind,profile,caseData)=>a.openForm?.(kind,profile,caseData),
      visit:id=>{const visit=detail?.activities.find(row=>row.id===id&&row.kind==="VISIT");if(editActivity("VISIT",visit||null)){if(!visit)q("clientActivityTitle").value="Dopasowanie i odbiór aparatów";q("clientActivityEditor").scrollIntoView?.({block:"center",behavior:"smooth"});}},
      reserve:async(profile,ids,attempt)=>{
        if(unsaved(false))throw new Error("Zapisz najpierw zmiany danych klienta.");
        const result=await a.reserveDevices(profile,ids,detail.links,attempt);
        detail=await rpc("satis_client_detail",{p_id:profile.id});
        getIndex();renderHistory();renderLinks();renderList();
        return result;
      }});
    function journeyContext(){getIndex();return detail?{...detail,sources:sourceRows||[]}:null;}
    function renderContactSummary(profile) {
      q("clientsDialog").dataset.locationTone=["T12","P50","P63"].includes(profile.location)?profile.location:"";
      const summary=q("clientsContactSummary");if(!summary)return;summary.replaceChildren();
      if(profile.phone)summary.append(node("span",a.phone(profile.phone),"clients-contact-phone"));
      if(profile.location)summary.append(a.locationPill(profile.location));
    }
    function coreBusy() { return busy || Boolean(journey?.busy?.()); }
    function showCard(title="Karta klienta") {
      const dialog=q("clientsDialog");if(!allowed()||!dialog?.showModal)return;
      q("clientsDialogTitle").textContent=title==="Karta klienta"?(detail?.profile.full_name||"Karta klienta"):title;
      if(!dialog.open)dialog.showModal();
    }
    function setCardPanel(value) {
      cardPanel=["case","history","contact"].includes(value)?value:"case";
      const panels={case:"clientsCasePanel",history:"clientsHistoryPanel",contact:"clientsContactPanel"};
      for(const [key,id]of Object.entries(panels))if(q(id))q(id).hidden=key!==cardPanel;
      q("clientsCard").querySelectorAll("[data-client-panel]").forEach(tab=>{const active=tab.dataset.clientPanel===cardPanel;tab.setAttribute("aria-selected",String(active));tab.tabIndex=active?0:-1;});
      if(cardPanel==="contact"&&q("clientsContactDetails"))q("clientsContactDetails").open=true;
      a.closeDatePicker?.();
    }
    q("clientsCard").querySelectorAll("[data-client-panel]").forEach((tab,index,tabs)=>{
      tab.addEventListener("click",()=>{if(allowed()&&!coreBusy())setCardPanel(tab.dataset.clientPanel);});
      tab.addEventListener("keydown",event=>{if(!allowed()||coreBusy()||!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;event.preventDefault();
        const next=event.key==="Home"?0:event.key==="End"?tabs.length-1:(index+(event.key==="ArrowRight"?1:-1)+tabs.length)%tabs.length;
        setCardPanel(tabs[next].dataset.clientPanel);tabs[next].focus();});
    });
    function closeCard(discardChanges=true) {
      if(booking)return closeBooking(discardChanges);
      if(coreBusy()){notify("Poczekaj na zakończenie zapisu.",true);return false;}
      if(discardChanges&&!discard())return false;
      a.closeDatePicker?.();q("clientsDialog")?.close?.();
      if(discardChanges){profileDirty=false;activityDirty=false;journey?.clear();updateProfileSave();}
      return true;
    }
    q("clientsDialogClose")?.addEventListener("click",()=>closeCard());
    q("clientsDialog")?.addEventListener("cancel",event=>{event.preventDefault();
      if(q("clientsDialog").querySelector?.(".two-month-picker:not([hidden])")){a.closeDatePicker?.();return;}closeCard();});
    q("clientsDialog")?.addEventListener("click",event=>{if(event.target!==q("clientsDialog"))return;const rect=event.currentTarget.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeCard();});
    function updateProfileSave() {
      q("clientsForm").querySelectorAll('button[type="submit"][data-client-write]').forEach(control => {
        control.textContent = "Zapisz dane";
        control.classList.toggle("client-journey-unsaved", profileDirty);
      });
    }
    function node(tag, text = "", className = "") { const n = d.createElement(tag); n.textContent = text; n.className = className; return n; }
    function button(text, action, className = "reset-filters-btn") {
      const b = node("button", text, className); b.type = "button";
      b.addEventListener("click", event => {if (allowed() && !coreBusy()) action(event);}); return b;
    }
    function notify(text, error = false) {
      q("clientsMessage").textContent = sourceSearchMissing && !text.includes(sourceSearchWarning) ? [text, sourceSearchWarning].filter(Boolean).join(" ") : text;
      q("clientsMessage").dataset.error = String(error || sourceSearchMissing);
      if(q("clientsDialogMessage")){q("clientsDialogMessage").textContent=q("clientsMessage").textContent;q("clientsDialogMessage").dataset.error=q("clientsMessage").dataset.error;}
    }
    function getIndex() {
      try {
        const rows = a.sources();
        if (rows !== sourceRows) { index = sourceIndex(rows); sourceRows = rows; }
        sourcesUnavailable = false;
      } catch {
        index = sourceIndex([]); sourceRows = null; sourcesUnavailable = true;
      }
      return index;
    }
    async function rpc(name, args = {}) {
      if (!allowed()) throw new Error("Brak dostępu do kartoteki.");
      const epoch = generation, user = a.user();
      const result = await a.rpc(name, args);
      const journeyRequest = name.startsWith("satis_client_journey_");
      if (epoch !== generation || !allowed() || user !== a.user()) throw new Error("Sesja została zakończona.");
      if (result.error) {
        const e = new Error(result.error.code === "PT409" ? "Dane zmieniły się na innym komputerze. Odśwież kartę przed kolejnym zapisem."
          : result.error.code === "PT423" ? "Karta z tym nazwiskiem i telefonem już istnieje. Wyszukaj ją również w archiwum."
          : result.error.code === "PT422" ? "Termin nakłada się na inną wizytę w tym gabinecie."
          : result.error.code === "42501" ? "Baza nie przyznała dostępu do kartoteki temu kontu."
          : result.error.code === "PT426" ? "Wybierz aktywną usługę przed zapisaniem wizyty."
          : result.error.code === "PT427" ? "Termin wykracza poza godziny otwarcia wybranego gabinetu."
          : result.error.code === "PT428" ? "Nie można planować wizyt w soboty, niedziele ani święta. Wybierz dzień roboczy."
          : result.error.code === "PT429" ? "Osiągnięto limit tej usługi w danym dniu, tygodniu, miesiącu lub roku. Wybierz inny termin."
          : result.error.code === "23505" ? "Taka nazwa usługi już istnieje. Edytuj istniejącą usługę."
          : /PGRST202|42883|42P01/.test(result.error.code || "") ? journeyRequest
            ? "Przebieg wymaga uruchomienia supabase-client-journey.sql w SQL Editor." : name.startsWith("satis_client_schedule_")
            ? "Godziny i limity wymagają uruchomienia supabase-client-schedule.sql w SQL Editor."
            : "Kartoteka wymaga uruchomienia supabase-clients.sql w SQL Editor."
          : "Nie udało się wykonać operacji. Sprawdź połączenie; niezapisane dane pozostają w formularzu.");
        e.code = result.error.code;
        if (/PGRST202|42883|42P01/.test(e.code || "") && name === "satis_clients_follow_up_search") e.message = "Filtry decyzji i NFZ wymagają uruchomienia supabase-clients-loan-filters.sql w SQL Editor. Pozostałe filtry są dostępne.";
        if (/PGRST202|42883|42P01/.test(e.code || "") && !name.startsWith("satis_client_schedule_") && !["satis_clients_search","satis_clients_follow_up_search"].includes(name) && !journeyRequest) missingSchema = true;
        throw e;
      }
      if(!name.startsWith("satis_client_schedule_")&&!journeyRequest)missingSchema = false;
      return result.data;
    }
    async function write(action, id, data, revision) {
      const fingerprint = JSON.stringify([action, id, data, revision ?? null]);
      if (!operations.has(fingerprint)) operations.set(fingerprint, a.id());
      const result = await rpc("satis_clients_write", {p_request_id: operations.get(fingerprint), p_action: action,
        p_id: id, p_expected_revision: revision ?? null, p_data: data});
      operations.delete(fingerprint);
      return result;
    }
    async function guarded(work) {
      if (!allowed() || coreBusy()) return;
      const epoch = generation; busy = true; setBusy(true);
      try { await work(); }
      catch (e) { if (epoch === generation && allowed()) notify(e.message, true); }
      finally { if (epoch === generation && allowed()) { busy = false; setBusy(false); } }
    }
    function setBusy(value) {
      const independentlyOwned = control => q("clientJourney")?.contains?.(control);
      q("clientsNotebook").querySelectorAll("input,select,textarea,button").forEach(control => {
        if(independentlyOwned(control))return;
        control.disabled = value || control.dataset.closed==="true";
      });
      q("clientsNotebook").querySelectorAll("[data-client-write]").forEach(control => {if(!independentlyOwned(control))control.disabled = value || !loaded || missingSchema || control.dataset.closed==="true";});
      q("clientsNotebook").querySelectorAll("[data-schedule-write]").forEach(control=>{if(!independentlyOwned(control))control.disabled=value || !scheduleReady;});
      q("clientVisitService").disabled=value || !scheduleReady;
      q("clientsBookingSave").textContent=value&&booking?"Zapisywanie…":"Zapisz wizytę";
      updateProfileSave();
    }
    function renderList() {
      if (!allowed()) return clear();
      const location = clientLocation;
      const filtered = profiles.filter(profile => !location || profile.location === location);
      const list = q("clientsList");
      list.replaceChildren(...filtered.map(profile => {
        const b = button("", () => {void guarded(() => select(profile.id));}, "clients-person");
        b.setAttribute("aria-pressed", String(detail?.profile.id === profile.id));
        const heading = node("div", "", "clients-person-heading");
        heading.append(node("strong", profile.full_name), a.locationPill(profile.location));
        b.append(heading, node("span", a.phone(profile.phone) || "Brak telefonu"));
        return b;
      }));
      q("clientsCount").textContent = `${filtered.length} na liście · razem ${total}`;
      q("clientsMore").hidden = profiles.length >= total;
      q("clientsListEmpty").hidden = filtered.length > 0;
      const query = q("clientsSearch").value.trim();
      const proposed = q("clientsSuggestions");
      proposed.replaceChildren();
      if (query.length >= 2 && !q("clientsArchived").checked && !clientWorkFilter && !clientDecisionFilter && !clientNfzFilter) {
        for (const candidate of suggestions(getIndex(), query).filter(item => {
          if (sourceSearchMissing || (location && !item.rows.some(row => row.location === location))) return false;
          const matches = profiles.filter(profile => normalized(profile.full_name) === normalized(item.name)
            && (!item.phone || !phoneKey(profile.phone) || phoneKey(profile.phone) === item.phone));
          return item.ambiguous || matches.length !== 1;
        }).slice(0, 30)) {
          const b = button("", () => newCard(candidate), "clients-person clients-proposed");
          const heading = node("div", "", "clients-person-heading"), places = node("span", "", "clients-person-places");
          for (const place of [...new Set(candidate.rows.map(row=>row.location))].filter(place=>["T12","P63","P50"].includes(place))) places.append(a.locationPill(place));
          heading.append(node("strong", candidate.name), places);
          b.append(heading, node("span", `${candidate.rows.length} wpisów źródłowych · wymaga potwierdzenia osoby`));
          if (candidate.ambiguous) b.append(node("small", "Różne dane kontaktowe — możliwe różne osoby", "clients-warning"));
          proposed.append(b);
        }
      }
      q("clientsSuggestionsSection").hidden = !proposed.children.length;
    }
    async function list(append = false) {
      if (!allowed()) return;
      const sequence = ++listSequence;
      const offset = append ? profiles.length : 0;
      const query = q("clientsSearch").value.trim();
      const args = {p_query: query, p_offset: offset, p_archived: q("clientsArchived").checked, p_location: clientLocation};
      const sourceNames = query.length >= 2 ? [...new Set(suggestions(getIndex(), query).flatMap(item => item.rows.map(row => row.name)))] : [];
      if(sourceNames.length>2000){profiles=[];total=0;renderList();throw new Error("Wyszukiwanie pasuje do ponad 2000 osób w dokumentach. Wpisz dokładniejszy model, nazwisko lub numer seryjny.");}
      let data, missingSearch = false;
      if (clientDecisionFilter || clientNfzFilter) {
        try {
          data = await rpc("satis_clients_follow_up_search", {...args, p_source_names: sourceNames,
            p_filter: clientWorkFilter, p_decision: clientDecisionFilter, p_nfz: clientNfzFilter});
        } catch (error) {
          if (sequence === listSequence) { profiles=[];total=0;renderList(); }
          if (clientDecisionFilter === "RETESTING" && error.code === "22023") {
            throw new Error("Filtr „Testuje kolejny aparat” wymaga aktualizacji supabase-clients-loan-filters.sql w SQL Editor.");
          }
          throw error;
        }
      } else if (sourceNames.length || clientWorkFilter) {
        try { data = await rpc("satis_clients_search", {...args, p_source_names: sourceNames, ...(clientWorkFilter?{p_filter:clientWorkFilter}:{})}); }
        catch (error) {
          if (!/^(PGRST202|42883)$/.test(error.code || "")) throw error;
          missingSearch = true;
          data = clientWorkFilter?{profiles:[],total:0}:await rpc("satis_clients_overview", args);
        }
      } else data = await rpc("satis_clients_overview", args);
      if (sequence !== listSequence) return;
      const hadMissingSearch = sourceSearchMissing;
      sourceSearchMissing = missingSearch;
      profiles = append ? [...profiles, ...(data.profiles || [])] : data.profiles || [];
      total = Number(data.total) || 0; loaded = true;
      renderList(); setBusy(busy);
      if (sourceSearchMissing) notify(sourceSearchWarning, true);
      else if (hadMissingSearch) notify("");
    }
    function syncStreetFields(read=false, final=false) {
      if (!a.streetParts) return;
      const name=q("clientStreetName"),house=q("clientHouseNumber"),flat=q("clientFlatNumber");
      const source=read?{street:q("clientStreet").value}:final&&!house.value&&!flat.value?{street:name.value}
        :{streetName:name.value,houseNumber:house.value,flatNumber:flat.value};
      const parts=a.streetParts(source);
      q("clientStreet").value=parts.street;
      if(read||final){name.value=parts.streetName;house.value=parts.houseNumber;flat.value=parts.flatNumber;}
      house.required=Boolean(flat.value);
      if(parts.streetNeedsReview)q("clientAddressHint").textContent="Adres niestandardowy — sprawdź podział ulicy i numerów.";
    }
    function fillProfile(profile) {
      profileDirty = false; activityDirty = false;
      updateProfileSave();
      autoCity = ""; autoPostal = "";
      q("clientAddressHint").textContent = ""; q("clientCitySuggestions").replaceChildren();
      for (const [id, field] of [["clientName","full_name"],["clientPhone","phone"],["clientStreet","street"],
        ["clientPostal","postal_code"],["clientCity","city"],["clientLocation","location"]]) q(id).value = profile[field] || (field === "location" ? a.station() : "");
      q("clientPhone").value = a.phone(profile.phone);
      syncStreetFields(true);
      a.locationAccent(q("clientLocation"));
      q("clientsCard").hidden = false;
      q("clientsCardTitle").textContent = profile.full_name || "Nowy klient";
      renderContactSummary(profile);
      q("clientArchive").hidden = !profile.id;
      q("clientArchive").textContent = profile.archived ? "Przywróć kartę" : "Archiwizuj";
      q("clientDelete").hidden = !profile.id;
      q("clientActivitySection").hidden = !profile.id || profile.archived;
      q("clientSourceSection").hidden = !profile.id;
      q("clientActivityEditor").hidden = true;
      editingActivity = null;
    }
    function newCard(candidate = null) {
      if (!allowed() || coreBusy() || !discard()) return;
      detailSequence++; detail = null; newProfileId = a.id();
      journey?.clear();
      const parts = a.addressParts(candidate?.address || "");
      fillProfile({full_name: candidate?.name || "", phone: candidate?.phone || "", street: parts.street || "",
        postal_code: parts.postalCode || "", city: parts.city || "", location: candidate?.location || a.station()});
      selectedSources.clear(); profileDirty = true; updateProfileSave();
      if(q("clientsContactDetails"))q("clientsContactDetails").open=true;
      setCardPanel("contact");
      q("clientHistory").replaceChildren(); q("clientOperations").replaceChildren();
      q("clientIdentityWarning").hidden = !candidate;
      q("clientIdentityWarning").textContent = candidate ? "To propozycja danych, nie potwierdzona tożsamość. Sprawdź osobę i dane kontaktowe. Po zapisaniu wybierz jej właściwe dokumenty." : "";
      showCard("Nowy klient");q("clientName").focus();
    }
    async function select(id) {
      if (!discard()) return;
      const sequence = ++detailSequence;
      const data = await rpc("satis_client_detail", {p_id: id});
      if (sequence !== detailSequence) return;
      const changedClient=detail?.profile.id!==id;
      if (changedClient) selectedSources.clear();
      detail = data; fillProfile(data.profile);
      if(q("clientsContactDetails"))q("clientsContactDetails").open=false;
      setCardPanel(changedClient?"case":cardPanel);
      q("clientIdentityWarning").hidden = true;
      renderHistory(); renderLinks(); renderList();
      await journey?.show(journeyContext());
      showCard();
    }
    async function saveProfile() {
      if (journey?.busy?.() || journey?.dirty()) {
        notify("Zapisz najpierw przebieg klienta przed zapisem danych.", true); return;
      }
      normalizeContact();
      const data = profilePayload({name:q("clientName").value,phone:q("clientPhone").value,street:q("clientStreet").value,
        postal:q("clientPostal").value.trim(),city:q("clientCity").value,location:q("clientLocation").value,archived:detail?.profile.archived}, a.person, value=>a.streetParts?value:a.street(value), a.city);
      const id = detail?.profile.id || newProfileId || (newProfileId = a.id());
      if (!detail && profiles.some(p => normalized(p.full_name) === normalized(data.full_name) && data.phone && phoneKey(p.phone) === data.phone)) {
        throw new Error("Karta z tym nazwiskiem i telefonem już jest na liście. Otwórz ją zamiast tworzyć kolejną.");
      }
      await write("PROFILE", id, data, detail?.profile.revision);
      profileDirty = false; activityDirty = false;
      await select(id);
      await list();
      const remaining = detail.profile.archived ? 0 : sourceCandidates().length;
      notify(remaining ? `Karta zapisana. Dokumenty do potwierdzenia: ${remaining}. Wybierz właściwe dokumenty poniżej.`
        : "Karta zapisana. Dane źródłowe nie zostały zmienione.");
    }
    async function archive() {
      if (journey?.dirty() && unsaved()) return;
      if (!detail || !discard() || !a.confirm(detail.profile.archived ? "Przywrócić kartę klienta?" : "Zarchiwizować kartę? Dane pozostaną w archiwum; najpierw zakończ lub anuluj zaplanowane wizyty.")) return;
      const p = detail.profile;
      const data = Object.fromEntries(["full_name","phone","street","postal_code","city","location"].map(key => [key,p[key]]));
      await write("PROFILE", p.id, {...data,archived:!p.archived},p.revision);
      profileDirty = false; activityDirty = false;
      await select(p.id); await list(); await upcoming(); notify("Zmieniono archiwizację karty.");
    }
    async function remove() {
      if (journey?.dirty() && unsaved()) return;
      if (!detail || !discard() || !a.confirm("Trwale usunąć tę kartę, jej wizyty, notatki i powiązania? Oryginalne wpisy w Bazie, Serwisie i Umowach nie zostaną usunięte. Nie można tego cofnąć w aplikacji.")) return;
      await write("DELETE", detail.profile.id, {}, detail.profile.revision);
      profileDirty = false; activityDirty = false;
      detail = null; q("clientsCard").hidden = true; q("clientsForm").reset(); q("clientActivityEditor").reset();
      q("clientsDialog")?.close?.();
      journey?.clear();
      q("clientHistory").replaceChildren(); q("clientOperations").replaceChildren();
      await list(); await upcoming(); notify("Karta usunięta. Dokumenty źródłowe pozostały bez zmian.");
    }
    function sourceCandidates() {
      if (!detail || !allowed()) return [];
      const idx = getIndex(), linked = new Set(detail.links.map(link => `${link.source_type}:${link.source_id}`));
      const rows = idx.byName.get(normalized(detail.profile.full_name)) || [];
      return rows.filter(row => !linked.has(sourceKey(row)));
    }
    function renderLinks() {
      if (!detail || !allowed()) return;
      const candidates = sourceCandidates();
      const visible = candidates.slice(0, 100), keys = new Set(visible.map(sourceKey));
      selectedSources = new Set([...selectedSources].filter(key => keys.has(key)));
      const bulk = button("", () => {void guarded(linkSelectedSources);});
      bulk.dataset.clientWrite = "";
      const updateSelection = () => {
        bulk.textContent = `Potwierdź wybrane (${selectedSources.size})`;
        bulk.dataset.closed = String(!selectedSources.size);
        bulk.disabled = coreBusy() || !selectedSources.size;
      };
      updateSelection();
      q("clientCandidates").replaceChildren(...visible.map(row => {
        const line = node("div", "", "client-source-row");
        const content = node("div");
        content.append(node("strong", `${row.kind} · ${row.date ? a.date(row.date) : "bez daty"}`),
          node("span", [row.name,row.model,row.serial,row.number,row.location].filter(Boolean).join(" · ")),
          node("small", [row.phone ? a.phone(row.phone) : "brak telefonu",row.address || "brak adresu"].join(" · ")));
        if (phoneKey(row.phone) && detail.profile.phone && phoneKey(row.phone) !== phoneKey(detail.profile.phone)) content.append(node("small", "Inny telefon — sprawdź osobę", "clients-warning"));
        const label = node("label"), check = node("input");
        check.type = "checkbox"; check.checked = selectedSources.has(sourceKey(row));
        check.setAttribute("aria-label", `Wybierz dokument: ${[row.kind,row.number,row.serial,row.model].filter(Boolean).join(" · ")}`);
        check.addEventListener("change", () => {
          if (!allowed() || coreBusy()) {check.checked = selectedSources.has(sourceKey(row)); return;}
          if (check.checked) selectedSources.add(sourceKey(row)); else selectedSources.delete(sourceKey(row));
          updateSelection();
        });
        label.append(check, node("span", "Wybierz"));
        line.append(label, content, button("Potwierdź powiązanie", () => {void guarded(async () => {
          if (unsaved()) return;
          if (!a.confirm("Potwierdzasz, że ten dokument dotyczy tej osoby? Samo zgodne imię i nazwisko nie wystarcza.")) return;
          await write("LINK",detail.profile.id,{source_type:row.type,source_id:row.id},detail.profile.revision);
          await select(detail.profile.id); notify("Powiązanie potwierdzone.");
        });}));
        return line;
      }));
      if (visible.length) q("clientCandidates").append(node("p", "Sprawdź osobę, telefon i adres przy każdym wybranym dokumencie. Zgodne imię i nazwisko nie wystarcza.", "clients-warning"), bulk);
      q("clientCandidatesEmpty").hidden = candidates.length > 0;
      q("clientCandidatesCount").textContent = `${candidates.length}${candidates.length > 100 ? " · pokazano pierwsze 100" : ""}`;
    }
    async function linkSelectedSources() {
      if (!detail || unsaved()) return;
      const candidates = sourceCandidates().slice(0, 100).filter(row => selectedSources.has(sourceKey(row)));
      if (!candidates.length || !a.confirm(`Potwierdzić wybrane dokumenty (${candidates.length}) dla ${detail.profile.full_name}? Sprawdź osobę, telefon i adres. Zgodne nazwisko nie wystarcza.`)) return;
      const id = detail.profile.id;
      try {
        for (const row of candidates) {
          await write("LINK", id, {source_type:row.type,source_id:row.id}, detail.profile.revision);
          selectedSources.delete(sourceKey(row));
          await select(id);
        }
      } catch (error) {
        // Refresh confirmed links after an uncertain acknowledgment before retrying.
        try { await select(id); } catch { /* Retain the last confirmed card if refresh fails. */ }
        throw new Error(`Nie udało się zakończyć potwierdzania dokumentów. Zapisane powiązania pozostają zachowane. ${error.message}`);
      }
      notify(`Potwierdzono powiązania: ${candidates.length}.`);
    }
    function renderHistory() {
      if (!detail || !allowed()) return;
      const idx = getIndex(), linked = linkedTimeline(idx,detail.links);
      const changedPerson = linked.filter(row => normalized(row.name) !== normalized(detail.profile.full_name));
      const lines = linked.filter(row => !changedPerson.includes(row)).map(row => ({...row,date:row.date || "",time:row.date || "",source:true}));
      for (const event of detail.activities) lines.push({...event,time:event.starts_at || event.created_at,source:false});
      lines.sort((x,y) => String(y.time).localeCompare(String(x.time)));
      q("clientHistory").replaceChildren(...lines.filter(row => timelineKind === "all" || (timelineKind === "source") === row.source).map(row => {
        const item = node("article", "", "client-timeline-item"), content = node("div");
        if (row.source) {
          content.append(node("strong", `${row.kind} · ${row.date ? a.date(row.date) : "bez daty"}`), node("span",[row.model,row.serial,row.number,row.status,row.location].filter(Boolean).join(" · ")));
          item.append(content,button("Otwórz", () => {if (allowed() && !busy && closeCard()) row.open();}),button("Odłącz", () => {void guarded(async () => {
            if (unsaved()) return;
            if (!a.confirm("Odłączyć ten dokument od karty? Oryginalny dokument pozostanie bez zmian.")) return;
            await write("UNLINK",detail.profile.id,{source_type:row.type,source_id:row.id},detail.profile.revision); await select(detail.profile.id);
          });}));
        } else {
          content.append(node("strong", row.kind === "VISIT" ? `${a.dateTime(row.starts_at)} · ${visitLabels[row.status]}` : `${a.dateTime(row.created_at)} · Notatka`), node("span",row.title),node("p",row.note,"client-note"));
          if(row.kind==="VISIT" && row.service_id)content.append(node("small",`Cena wizyty: ${priceLabel(row.service_price)}`));
          item.dataset.visitStatus = row.status;
          item.append(content,button("Edytuj", () => editActivity(row.kind,row)));
        }
        return item;
      }));
      const unavailable = detail.links.filter(link => !idx.byKey.has(`${link.source_type}:${link.source_id}`));
      for (const row of changedPerson) {
        const warning = node("div","","client-source-row clients-warning");
        warning.append(node("span",`${row.kind}: dokument ma teraz inne dane osoby. Sprawdź powiązanie w źródle.`),button("Odłącz",()=>{void guarded(async()=>{
          if (unsaved()) return;
          if(!a.confirm("Odłączyć dokument z innymi danymi osoby? Oryginał pozostanie bez zmian."))return;
          await write("UNLINK",detail.profile.id,{source_type:row.type,source_id:row.id},detail.profile.revision);await select(detail.profile.id);
        });}));
        q("clientHistory").append(warning);
      }
      if (unavailable.length) q("clientHistory").append(node("p",`Nie załadowano ${unavailable.length} powiązanych rekordów źródłowych. Odśwież dane aplikacji; powiązania nie zostały usunięte.`));
      if (!lines.length && !unavailable.length && !changedPerson.length) {
        const pending = sourceCandidates().length;
        q("clientHistory").append(node("p", sourcesUnavailable
          ? "Nie udało się odczytać dokumentów. Odśwież dane aplikacji."
          : pending ? `Dokumenty do potwierdzenia: ${pending}. Wybierz właściwe dokumenty lub potwierdź je indywidualnie poniżej.`
          : "Brak dokumentów i działań dla tej karty."));
      }
      if (lines.length && !lines.some(row => timelineKind === "all" || (timelineKind === "source") === row.source)) {
        q("clientHistory").append(node("p","Brak wpisów w wybranym filtrze historii."));
      }
      if (detail.activities.length >= 200) q("clientHistory").append(node("p","Pokazano 200 ostatnich działań na karcie."));
      q("clientOperations").replaceChildren(...detail.operations.map(event => node("p",`${a.dateTime(event.created_at)} · ${event.operation} · ${event.actor_id}`)));
    }
    function editActivity(kind, event = null) {
      if (!detail || detail.profile.archived || !allowed() || coreBusy()) return;
      if (journey?.dirty() && unsaved()) return;
      if (profileDirty) { notify("Zapisz najpierw zmienione dane kontaktowe.", true); return; }
      if (activityDirty && !discard()) return;
      activityDirty = false;
      editingActivity = event; activityId = event?.id || a.id();
      q("clientActivityEditor").hidden = false; q("clientActivityKind").value = kind;
      q("clientActivityTitle").value = event?.title || (kind === "VISIT" ? "Wizyta kontrolna" : "Ustalenia");
      q("clientActivityNote").value = event?.note || "";
      const localDate = event?.starts_at ? localInput(event.starts_at) : "";
      a.setDate(q("clientVisitDate"), localDate.slice(0, 10));
      q("clientVisitTime").value = localDate.slice(11, 16);
      q("clientVisitDate").required = kind === "VISIT";
      q("clientVisitTime").required = kind === "VISIT";
      q("clientVisitDuration").value = String(event?.duration_minutes || 30);
      renderServiceOptions(event?.service_id||"");
      q("clientVisitLocation").value = event?.location || detail.profile.location;
      a.locationAccent(q("clientVisitLocation"));
      q("clientVisitStatus").value = event?.status || "PLANNED";
      q("clientVisitFields").hidden = kind !== "VISIT";
      setCardPanel("case");q("clientActivityTitle").focus();
      showCard();
      if(kind === "VISIT") {
        scheduleLocation=q("clientVisitLocation").value;
        if(localDate)scheduleAnchor=localDate.slice(0,10);
        renderSchedule();
      }
      return true;
    }
    async function saveActivity() {
      if (!detail) return;
      if (journey?.dirty() && unsaved()) return;
      const kind = q("clientActivityKind").value, title = q("clientActivityTitle").value.trim(), note = q("clientActivityNote").value.trim();
      if (!title || title.length > 160 || note.length > 2000) throw new Error("Podaj krótki tytuł; notatka może mieć maksymalnie 2000 znaków.");
      if (/(?:^|\D)\d{11}(?!\d)/.test(`${title} ${note}`)) throw new Error("Nie wpisuj numeru PESEL w temacie ani notatce.");
      const startsAt = kind === "VISIT" ? visitStart(a.isoDate(q("clientVisitDate").value), q("clientVisitTime").value) : null;
      if(kind==="VISIT" && q("clientVisitStatus").value==="PLANNED")checkVisitDay(a.isoDate(q("clientVisitDate").value),startsAt,Number(q("clientVisitDuration").value));
      const data = {customer_id:detail.profile.id,kind,title,note,starts_at:startsAt,
        duration_minutes:Number(q("clientVisitDuration").value),location:q("clientVisitLocation").value,
        status:kind === "VISIT" ? q("clientVisitStatus").value : "COMPLETED"};
      if(scheduleReady)data.service_id=kind==="VISIT"?(q("clientVisitService").value||null):null;
      try { await write("ACTIVITY",activityId,data,editingActivity?.revision); }
      catch (e) {
        if (e.code !== "PT422" || !a.confirm("W tym gabinecie jest już wizyta w tym czasie. Zapisać mimo nakładania terminów?")) throw e;
        await write("ACTIVITY",activityId,{...data,allow_overlap:true},editingActivity?.revision);
      }
      activityDirty = false;
      await select(detail.profile.id); await upcoming(); notify("Wpis zapisany w historii klienta.");
    }
    async function upcoming() {
      if (!allowed()) return;
      const sequence = ++visitSequence;
      const data = await rpc("satis_clients_upcoming");
      if (sequence !== visitSequence) return;
      visits = Array.isArray(data) ? data : [];
      visitsLoaded=true;visitsFetchedAt=a.today?.()||localInput(new Date()).slice(0,10);
      renderVisits(); a.refreshCalendar();
    }
    function renderVisits() {
      if (!allowed()) return;
      const now = Date.now(), today = localInput(now).slice(0,10);
      const due = visits.filter(visit => localInput(visit.starts_at).slice(0,10) <= today);
      q("clientsReminderBtn").hidden = due.length === 0;
      q("clientsReminderBtn").textContent = `Wizyty · ${due.length}`;
      q("clientsVisitList").replaceChildren(...visits.filter(visit => !clientLocation || visit.location === clientLocation).slice(0,100).map(visit => {
        const b = button("", () => {void guarded(() => select(visit.customer_id));},"client-visit");
        b.dataset.overdue = String(new Date(visit.starts_at).getTime() < now);
        const heading = node("div", "", "clients-person-heading");
        heading.append(node("strong",a.dateTime(visit.starts_at)),a.locationPill(visit.location));
        b.append(heading,node("span",visit.full_name),node("small",visit.title)); return b;
      }));
      q("clientsVisitsEmpty").hidden = visits.some(visit => !clientLocation || visit.location === clientLocation);
      renderSchedule();
    }
    const clock = minutes => `${String(Math.floor(minutes/60)).padStart(2,"0")}:${String(minutes%60).padStart(2,"0")}`;
    function checkVisitDay(day, startsAt, duration=0) {
      const last=duration>0?localInput(new Date(new Date(startsAt).getTime()+duration*60000-1)).slice(0,10):day;
      if(nonworkingDay(day,a.holiday) || nonworkingDay(last,a.holiday))throw new Error("Nie można planować wizyt w soboty, niedziele ani święta. Wybierz dzień roboczy.");
    }
    function openVisit(visit) {void guarded(()=>select(visit.customer_id));}
    function bookSlot(day, minutes) {
      const opening=openingForDay(scheduleConfig.hours,scheduleLocation,day);
      const end=opening&&!opening.closed?Number(opening.to.slice(0,2))*60+Number(opening.to.slice(3)):1440;
      openBooking(day,minutes,Math.min(minutes+30,end));
    }
    function bookingMessage(text="") {q("clientsBookingMessage").textContent=text;}
    function bookingChanged() {booking.dirty=true;q("clientsBookingSave").classList.toggle("client-journey-unsaved",true);}
    function bookingDuration() {
      const duration=timeMinutes(q("clientsBookingTo").value)-timeMinutes(q("clientsBookingFrom").value);
      q("clientsBookingDuration").textContent=Number.isFinite(duration)&&duration>=5&&duration<=240?`Czas wizyty: ${duration} min`:"Wybierz przedział od 5 do 240 minut w tym samym dniu.";
      return duration;
    }
    function timeMinutes(value) {return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;}
    function renderBookingTimes(focusField="") {
      if(!booking||!allowed())return;
      const opening=openingForDay(scheduleConfig.hours,booking.location,booking.day);
      const from=opening?timeMinutes(opening.from):0,to=opening?timeMinutes(opening.to):1435;
      const start=timeMinutes(q("clientsBookingFrom").value);
      for(const field of ["clientsBookingFrom","clientsBookingTo"]){
        const input=q(field),host=q(`${field}Options`),endField=field==="clientsBookingTo";
        const lower=endField?Math.max(from,start+5):from,upper=endField?Math.min(to,start+240):to-5;
        const choices=[];
        for(let minute=Math.ceil(lower/5)*5;minute<=upper;minute+=5){
          const value=clock(minute),choice=button(value,()=>{
            if(!booking)return;input.value=value;bookingChanged();bookingDuration();bookingMessage();renderBookingTimes(field);
          },"clients-booking-time-choice");
          choice.dataset.minute=String(minute);choice.setAttribute("aria-pressed",String(input.value===value));choice.tabIndex=input.value===value?0:-1;choices.push(choice);
        }
        host.replaceChildren(...choices);
        const selected=choices.find(choice=>choice.dataset.minute===String(timeMinutes(input.value)));
        if(!selected&&choices.length)choices[0].tabIndex=0;
        if(!choices.length)host.append(node("p","Wpisz prawidłową godzinę rozpoczęcia."));
        if(selected){host.scrollTop=Math.max(0,selected.offsetTop-(host.clientHeight-selected.offsetHeight)/2);if(focusField===field)selected.focus({preventScroll:true});}
      }
    }
    function validateBooking(day,start,end,location) {
      if(!scheduleReady)throw new Error("Wczytaj godziny otwarcia i usługi przed zapisem wizyty.");
      if(!["T12","P50","P63"].includes(location))throw new Error("Wybierz gabinet w harmonogramie przed wskazaniem godziny.");
      if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>=1440||end-start<5||end-start>240)throw new Error("Wybierz przedział od 5 do 240 minut w tym samym dniu.");
      checkVisitDay(day,visitStart(day,clock(start)),end-start);
      const opening=openingForDay(scheduleConfig.hours,location,day);
      if(opening&&(opening.closed||start<timeMinutes(opening.from)||end>timeMinutes(opening.to)))throw new Error("Termin wykracza poza godziny otwarcia gabinetu.");
    }
    function openBooking(day,start,end) {
      if(!allowed()||coreBusy()||booking)return;
      try {
        validateBooking(day,start,end,scheduleLocation);
        if(profileDirty||activityDirty||journey?.dirty())throw new Error("Zapisz lub anuluj edycję karty klienta przed planowaniem wizyty.");
        const dialog=q("clientsBookingDialog");if(!dialog?.showModal)throw new Error("Odśwież stronę, aby otworzyć zapis wizyty.");
        booking={id:a.id(),day,location:scheduleLocation,client:detail?.profile.archived?null:detail?.profile||null,dirty:false};
        dialog.dataset.locationTone=booking.location;
        q("clientsBookingSummary").replaceChildren(node("strong",a.date(day)),a.locationPill(booking.location));
        q("clientsBookingFrom").value=clock(start);q("clientsBookingTo").value=clock(end);bookingDuration();bookingMessage();
        q("clientsBookingSearch").value=booking.client?.full_name||"";
        q("clientsBookingClient").textContent=booking.client?`${booking.client.full_name} · ${a.phone(booking.client.phone)||"Brak telefonu"}`:"Wybierz klienta z zapisanej kartoteki.";
        q("clientsBookingResults").replaceChildren();
        const empty=node("option","Wybierz usługę");empty.value="";
        q("clientsBookingService").replaceChildren(empty,...scheduleConfig.services.filter(item=>item.enabled).map(item=>{const option=node("option",`${item.name} · ${priceLabel(item.price)} · ${item.duration_minutes} min`);option.value=item.id;return option;}));
        q("clientsBookingService").value="";q("clientsBookingPrice").textContent="";
        q("clientsBookingSave").classList.toggle("client-journey-unsaved",false);
        if(!scheduleConfig.services.some(item=>item.enabled))bookingMessage("Dodaj aktywną usługę w sekcji Godziny otwarcia i usługi.");
        dialog.showModal();renderBookingTimes();(booking.client?q("clientsBookingService"):q("clientsBookingSearch")).focus();
      }catch(error){notify(error.message,true);}
    }
    function closeBooking(ask=true,force=false) {
      if(coreBusy()&&!force)return false;
      if(ask&&booking?.dirty&&!a.confirm("Porzucić niezapisaną wizytę?"))return false;
      booking=null;bookingSequence++;clearTimeout(bookingSearchTimer);q("clientsBookingDialog")?.close?.();
      q("clientsBookingDialog").dataset.locationTone="";
      for(const id of ["clientsBookingSearch","clientsBookingFrom","clientsBookingTo"])if(q(id))q(id).value="";
      for(const id of ["clientsBookingResults","clientsBookingSummary","clientsBookingClient","clientsBookingPrice","clientsBookingMessage","clientsBookingDuration"])q(id)?.replaceChildren();
      q("clientsBookingService")?.replaceChildren();q("clientsBookingFromOptions")?.replaceChildren();q("clientsBookingToOptions")?.replaceChildren();return true;
    }
    async function searchBookingClients(sequence) {
      if(!booking||!allowed()||sequence!==bookingSequence)return;
      try {
        const data=await rpc("satis_clients_overview",{p_query:q("clientsBookingSearch").value.trim(),p_offset:0,p_archived:false,p_location:""});
        if(!booking||sequence!==bookingSequence)return;
        q("clientsBookingResults").replaceChildren(...(data.profiles||[]).filter(item=>!item.archived).map(item=>{
          const choice=button("",()=>{if(!booking)return;booking.client=item;bookingChanged();bookingSequence++;clearTimeout(bookingSearchTimer);
            q("clientsBookingSearch").value=item.full_name;q("clientsBookingClient").textContent=`${item.full_name} · ${a.phone(item.phone)||"Brak telefonu"}`;q("clientsBookingResults").replaceChildren();bookingMessage();},"clients-person");
          const heading=node("div",undefined,"clients-person-heading");heading.append(node("strong",item.full_name),a.locationPill(item.location));choice.append(heading,node("small",a.phone(item.phone)||"Brak telefonu"));return choice;
        }));
        if(!data.profiles?.length)q("clientsBookingResults").append(node("p","Brak pasujących kart klientów."));
        else if(data.total>data.profiles.length)q("clientsBookingResults").append(node("p","Doprecyzuj nazwisko lub telefon, aby znaleźć pozostałych klientów."));
      }catch(error){if(booking&&sequence===bookingSequence)bookingMessage(error.message);}
    }
    async function saveBooking() {
      if(!booking)return;
      bookingSequence++;clearTimeout(bookingSearchTimer);
      const current=booking,service=scheduleConfig.services.find(item=>item.id===q("clientsBookingService").value&&item.enabled);
      try {
        if(!current.client?.id||current.client.archived)throw new Error("Wybierz klienta z wyników wyszukiwania.");
        if(!service)throw new Error("Wybierz aktywną usługę.");
        const start=timeMinutes(q("clientsBookingFrom").value),end=timeMinutes(q("clientsBookingTo").value);
        validateBooking(current.day,start,end,current.location);
        const data={customer_id:current.client.id,kind:"VISIT",title:service.name,note:"",starts_at:visitStart(current.day,clock(start)),duration_minutes:end-start,location:current.location,status:"PLANNED",service_id:service.id};
        try{await write("ACTIVITY",current.id,data,null);}catch(error){
          if(error.code!=="PT422"||!a.confirm("Termin nakłada się na inną wizytę w tym gabinecie. Zapisać mimo nakładania terminów?"))throw error;
          await write("ACTIVITY",current.id,{...data,allow_overlap:true},null);
        }
      }catch(error){if(allowed()&&booking===current)bookingMessage(error.message);return;}
      current.dirty=false;
      // Close after the write, independently of a later calendar refresh failure.
      closeBooking(false,true);
      try{await upcoming();if(allowed())notify("Wizyta zapisana w kalendarzu i historii klienta.");}
      catch{if(allowed())notify("Wizyta została zapisana. Odśwież harmonogram, aby wczytać jej aktualny widok.",true);}
    }
    function renderSchedule() {
      if(!allowed() || resizeDrag || slotDrag)return;
      const host=q("clientsSchedule"),range=scheduleRange(scheduleView,scheduleAnchor);
      const today=a.today?.()||localInput(new Date()).slice(0,10),coverageStart=shiftDay(visitsFetchedAt||today,-30),coverageEnd=shiftDay(visitsFetchedAt||today,90);
      const covered=day=>visitsLoaded && day>coverageStart && day<coverageEnd;
      if(d.activeElement!==q("clientsScheduleDate"))a.setDate(q("clientsScheduleDate"),scheduleAnchor);
      q("clientsSchedulePlaces").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.schedulePlace===scheduleLocation)));
      q("clientsScheduleViews").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.scheduleView===scheduleView)));
      const format=(day,options)=>new Intl.DateTimeFormat("pl-PL",options).format(new Date(`${day}T12:00:00`));
      q("clientsScheduleTitle").textContent=scheduleView==="month"?format(scheduleAnchor,{month:"long",year:"numeric"})
        : range.start===range.end?a.date(range.start):`${a.date(range.start)} – ${a.date(range.end)}`;
      q("clientsScheduleNotice").textContent=!visitsLoaded?"Harmonogram nie został jeszcze pobrany. Użyj Odśwież."
        : `Dane wizyt: ${a.date(shiftDay(coverageStart,1))} – ${a.date(shiftDay(coverageEnd,-1))}.${visits.length>=500?" Osiągnięto limit 500 wizyt — zestawienie może być niepełne.":""}`;
      host.replaceChildren();
      if(scheduleView==="month") {
        const grid=node("div","","clients-schedule-month");
        for(const label of ["Pon","Wt","Śr","Czw","Pt","Sob","Niedz"])grid.append(node("strong",label,"clients-schedule-weekday"));
        for(const day of range.days) {
          const cell=node("div","","clients-schedule-month-day"),header=button(format(day,{day:"numeric"}),()=>{scheduleAnchor=day;scheduleView="day";renderSchedule();},"clients-schedule-day-number");
          const holiday=a.holiday?.(day);if(holiday){cell.dataset.holiday="true";header.title=holiday.name;}
          cell.dataset.today=String(day===today);cell.dataset.outside=String(day.slice(0,7)!==scheduleAnchor.slice(0,7));
          cell.dataset.weekend=String([0,6].includes(new Date(`${day}T12:00:00`).getDay()));
          cell.append(header);
          if(!covered(day))cell.append(node("small",visitsLoaded?"Poza zakresem danych":"Brak danych"));
          else {
            const entries=scheduleDayVisits(visits,day,scheduleLocation);
            for(const item of entries.slice(0,3)) {
              const event=button(`${clock(item.startMinute)} ${item.visit.full_name}`,()=>openVisit(item.visit),"clients-schedule-month-event");
              event.dataset.locationTone=item.visit.location;event.title=`${clock(item.startMinute)}–${clock(item.endMinute)} · ${item.visit.full_name} · ${item.visit.location}`;cell.append(event);
            }
            if(entries.length>3)cell.append(button(`Jeszcze ${entries.length-3}`,()=>{scheduleAnchor=day;scheduleView="day";renderSchedule();},"reset-filters-btn"));
          }
          grid.append(cell);
        }
        host.append(grid);return;
      }
      const perDay=range.days.map(day=>scheduleDayVisits(visits,day,scheduleLocation)),items=perDay.flat();
      const openingDays=range.days.flatMap(day=>scheduleLocation?[openingForDay(scheduleConfig.hours,scheduleLocation,day)]
        :["T12","P63","P50"].map(location=>openingForDay(scheduleConfig.hours,location,day))).filter(entry=>entry && !entry.closed);
      const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
      const from=Math.min(openingDays.length?Math.min(...openingDays.map(entry=>Math.floor(minutes(entry.from)/60)*60)):7*60,...items.map(item=>Math.floor(item.startMinute/60)*60));
      const to=Math.max(openingDays.length?Math.max(...openingDays.map(entry=>Math.ceil(minutes(entry.to)/60)*60)):19*60,...items.map(item=>Math.ceil(item.endMinute/60)*60)),scale=1.5,height=(to-from)*scale;
      const grid=node("div","","clients-schedule-timeline");grid.style.gridTemplateColumns=`52px repeat(${range.days.length}, minmax(${range.days.length===7?130:180}px, 1fr))`;
      grid.append(node("span","","clients-schedule-day-heading"));
      for(const day of range.days) {
        const heading=node("div",format(day,{weekday:"short",day:"numeric",month:"short"}),"clients-schedule-day-heading");heading.dataset.today=String(day===today);grid.append(heading);
        const holiday=a.holiday?.(day);if(holiday){heading.dataset.holiday="true";heading.title=holiday.name;}
      }
      const axis=node("div","","clients-schedule-axis");axis.style.height=`${height}px`;
      for(let minute=from;minute<to;minute+=60){const label=node("span",clock(minute));label.style.top=`${(minute-from)*scale}px`;axis.append(label);}
      grid.append(axis);
      range.days.forEach((day,i)=>{
        const column=node("div","","clients-schedule-day");column.style.height=`${height}px`;
        column.dataset.day=day;
        const opening=openingForDay(scheduleConfig.hours,scheduleLocation,day);
        column.dataset.weekend=String([0,6].includes(new Date(`${day}T12:00:00`).getDay()));
        if(!covered(day)){column.append(node("p",visitsLoaded?"Poza zakresem danych":"Brak danych"));grid.append(column);return;}
        for(let minute=from;minute<to;minute+=15){
          const slot=button("",event=>{if(!column.suppressSlotClick||event.detail===0)bookSlot(day,minute);},"clients-schedule-slot");
          const length=15;
          const closed=nonworkingDay(day,a.holiday) || (opening && (opening.closed || minute<minutes(opening.from) || minute+length>minutes(opening.to)));
          slot.disabled=Boolean(closed);slot.dataset.closed=String(Boolean(closed));
          slot.style.top=`${(minute-from)*scale}px`;slot.style.height=`${15*scale}px`;
          const occupied=perDay[i].some(item=>item.startMinute<minute+length && item.endMinute>minute);
          slot.setAttribute("aria-label",`${a.date(day)}, ${clock(minute)}${closed?" · brak zapisów":""}${scheduleLocation?`, ${scheduleLocation}`:" — wybierz gabinet"}${occupied?" · zajęty termin":""}`);slot.title=`${a.date(day)} · ${clock(minute)}${closed?" · brak zapisów":""}${occupied?" · zajęty termin":""}`;
          column.append(slot);
        }
        const lower=opening&&!opening.closed?Math.max(from,minutes(opening.from)):from;
        const upper=opening&&!opening.closed?Math.min(to,minutes(opening.to)):to;
        let selection=null;
        const removeSelection=()=>{selection?.remove?.();selection=null;};
        const paintSelection=()=>{
          const range=slotDrag.range;selection.style.top=`${(range.start-from)*scale}px`;selection.style.height=`${(range.end-range.start)*scale}px`;
          selection.textContent=`${clock(range.start)}–${clock(range.end)}`;
        };
        column.addEventListener("pointerdown",pointer=>{
          const slot=pointer.target.closest?.(".clients-schedule-slot");
          if(!slot||slot.disabled||pointer.button!==0||pointer.pointerType==="touch"||!allowed()||coreBusy()||booking||resizeDrag)return;
          if(!scheduleReady||!scheduleLocation){bookSlot(day,from);return;}
          column.suppressSlotClick=false;pointer.preventDefault();slot.focus();
          const rect=column.getBoundingClientRect(),minute=from+Math.floor((pointer.clientY-rect.top)/scale/15)*15;
          slotDrag={column,pointerId:pointer.pointerId,day,anchor:minute,startY:pointer.clientY,moved:false,range:selectedTimeRange(minute,minute,lower,upper)};
          selection=node("div",undefined,"clients-schedule-selection");selection.setAttribute("aria-hidden","true");column.append(selection);paintSelection();column.setPointerCapture?.(pointer.pointerId);
        });
        column.addEventListener("pointermove",pointer=>{
          if(slotDrag?.column!==column||slotDrag.pointerId!==pointer.pointerId)return;
          slotDrag.moved=slotDrag.moved||Math.abs(pointer.clientY-slotDrag.startY)>4;
          slotDrag.range=selectedTimeRange(slotDrag.anchor,from+(pointer.clientY-column.getBoundingClientRect().top)/scale,lower,upper);paintSelection();
        });
        const cancelSelection=()=>{if(slotDrag?.column===column){slotDrag=null;column.suppressSlotClick=true;removeSelection();}};
        column.addEventListener("pointerup",pointer=>{
          if(slotDrag?.column!==column||slotDrag.pointerId!==pointer.pointerId)return;
          const drag=slotDrag;slotDrag=null;removeSelection();column.suppressSlotClick=true;setTimeout(()=>{column.suppressSlotClick=false;},0);column.releasePointerCapture?.(pointer.pointerId);
          if(drag.moved)openBooking(day,drag.range.start,drag.range.end);else bookSlot(day,drag.anchor);
        });
        column.addEventListener("pointercancel",cancelSelection);column.addEventListener("lostpointercapture",cancelSelection);
        column.addEventListener("keydown",event=>{if(event.key==="Escape"&&slotDrag?.column===column){event.preventDefault();const id=slotDrag.pointerId;cancelSelection();column.releasePointerCapture?.(id);}});
        for(const item of perDay[i]) {
          const event=node("div","","clients-schedule-event");event.dataset.locationTone=item.visit.location;
          event.style.top=`${(item.startMinute-from)*scale}px`;event.style.height=`${Math.max(24,(item.endMinute-item.startMinute)*scale-2)}px`;
          event.style.left=`calc(${item.lane*100/item.lanes}% + 2px)`;event.style.width=`calc(${100/item.lanes}% - 4px)`;
          event.title=`${clock(item.startMinute)}–${clock(item.endMinute)} · ${item.visit.full_name} · ${item.visit.location} · ${item.visit.title}`;
          const main=button("",()=>openVisit(item.visit),"clients-schedule-event-main"),time=node("strong",`${clock(item.startMinute)}–${clock(item.endMinute)}`);
          main.append(time,node("span",item.visit.full_name),node("small",item.visit.location));event.append(main);
          if(scheduleReady && localInput(item.visit.starts_at).slice(0,10)===day && item.endMinute<1440) {
            const handle=button("",()=>{},"clients-schedule-resize");handle.title="Przeciągnij, aby zmienić czas. Klawiatura: strzałka w górę / w dół.";
            handle.setAttribute("aria-label",`Zmień czas wizyty: ${item.visit.full_name}`);
            handle.addEventListener("pointerdown",pointer=>{
              if(!allowed() || coreBusy() || (pointer.button!==undefined && pointer.button!==0))return;
              pointer.preventDefault();pointer.stopPropagation?.();
              resizeDrag={visit:item.visit,startY:pointer.clientY,duration:Number(item.visit.duration_minutes),next:Number(item.visit.duration_minutes)};
              handle.setPointerCapture?.(pointer.pointerId);
            });
            handle.addEventListener("pointermove",pointer=>{
              if(!resizeDrag || resizeDrag.visit.id!==item.visit.id)return;
              resizeDrag.next=Math.min(resizedDuration(resizeDrag.duration,pointer.clientY-resizeDrag.startY,scale),Math.floor((1440-item.startMinute)/5)*5);
              event.style.height=`${Math.max(24,resizeDrag.next*scale-2)}px`;time.textContent=`${clock(item.startMinute)}–${clock(item.startMinute+resizeDrag.next)}`;
            });
            handle.addEventListener("pointerup",pointer=>{
              if(!resizeDrag || resizeDrag.visit.id!==item.visit.id)return;
              const drag=resizeDrag;resizeDrag=null;handle.releasePointerCapture?.(pointer.pointerId);
              if(drag.next!==drag.duration)void guarded(()=>resizeVisit(drag.visit,drag.next));else renderSchedule();
            });
            handle.addEventListener("pointercancel",()=>{resizeDrag=null;renderSchedule();});
            handle.addEventListener("lostpointercapture",()=>{if(resizeDrag?.visit.id===item.visit.id){resizeDrag=null;renderSchedule();}});
            handle.addEventListener("keydown",key=>{
              if(!["ArrowUp","ArrowDown"].includes(key.key))return;key.preventDefault();
              const duration=resizedDuration(Number(item.visit.duration_minutes),key.key==="ArrowDown"?5:-5,1);
              void guarded(()=>resizeVisit(item.visit,duration));
            });
            event.append(handle);
          }
          column.append(event);
        }
        grid.append(column);
      });
      host.append(grid);
    }
    async function resizeVisit(visit,duration) {
      try {
        if(!scheduleReady || profileDirty || activityDirty || journey?.dirty())throw new Error("Zapisz lub anuluj edycję formularza i przebiegu przed zmianą czasu wizyty.");
        const card=await rpc("satis_client_detail",{p_id:visit.customer_id}),row=card.activities.find(item=>item.id===visit.id);
        if(!row || String(row.revision)!==String(visit.revision))throw new Error("Wizyta zmieniła się na innym komputerze. Odśwież harmonogram.");
        if(row.status==="PLANNED")checkVisitDay(localInput(row.starts_at).slice(0,10),row.starts_at,duration);
        const data={customer_id:row.customer_id,kind:"VISIT",title:row.title,note:row.note,starts_at:row.starts_at,
          duration_minutes:duration,location:row.location,status:row.status,service_id:row.service_id||null};
        try {await write("ACTIVITY",row.id,data,row.revision);}
        catch(e){if(e.code!=="PT422" || !a.confirm("Wydłużona wizyta nakłada się na inny termin. Zapisać mimo nakładania?"))throw e;await write("ACTIVITY",row.id,{...data,allow_overlap:true},row.revision);}
        await upcoming();if(detail?.profile.id===visit.customer_id)await select(visit.customer_id);
        notify(`Czas wizyty zapisany: ${duration} min.`);
      } finally {renderSchedule();}
    }
    function renderServiceOptions(value=q("clientVisitService").value) {
      const select=q("clientVisitService"),empty=node("option","Wybierz usługę");empty.value="";
      const options=scheduleConfig.services.filter(service=>service.enabled || service.id===value).map(service=>{
        const option=node("option",`${service.name} · ${priceLabel(service.price)} · ${service.duration_minutes} min${service.enabled?"":" (nieaktywna)"}`);option.value=service.id;return option;
      });
      select.replaceChildren(empty,...options);select.value=value;select.required=scheduleReady && options.some(option=>scheduleConfig.services.some(s=>s.id===option.value && s.enabled)) && q("clientActivityKind").value==="VISIT";
      select.disabled=!scheduleReady || busy;
      renderVisitPrice();
    }
    function renderVisitPrice() {
      const id=q("clientVisitService").value,service=scheduleConfig.services.find(item=>item.id===id);
      const saved=editingActivity?.service_id===id;
      q("clientVisitPrice").textContent=service?`${saved?"Cena wizyty":"Cena brutto"}: ${priceLabel(saved?editingActivity.service_price:service.price)}`:"";
    }
    function fillHours() {
      const place=q("clientsOpeningPlace").value||a.station(),saved=scheduleConfig.hours.find(item=>item.location===place);
      hoursRevision=saved?.revision??null;hoursPlace=place;hoursDirty=false;
      q("clientsOpeningHint").textContent=saved?"Zapisane godziny są wspólne dla wszystkich komputerów.":"Godziny nieustawione. Poniżej propozycja — zacznie obowiązywać dopiero po zapisie.";
      q("clientsOpeningRows").replaceChildren(...["Poniedziałek","Wtorek","Środa","Czwartek","Piątek","Sobota","Niedziela"].map((label,i)=>{
        const day=saved?.days[i]||{closed:i>4,from:"09:00",to:"17:00"},row=node("div","","clients-opening-row"),closed=node("input"),from=node("input"),to=node("input");
        closed.type="checkbox";closed.checked=day.closed;closed.dataset.hoursClosed=String(i);
        const closedLabel=node("label");closedLabel.append(closed,node("span","Zamknięte"));
        from.type="time";from.value=day.from;from.dataset.hoursFrom=String(i);from.required=true;from.setAttribute("aria-label",`${label}: od`);
        to.type="time";to.value=day.to;to.dataset.hoursTo=String(i);to.required=true;to.setAttribute("aria-label",`${label}: do`);
        row.append(node("strong",label),from,to,closedLabel);return row;
      }));a.locationAccent(q("clientsOpeningPlace"));
    }
    function fillService(service=null) {
      serviceDirty=false;
      editingService=service;newServiceId=service?.id||a.id();
      for(const [id,key] of [["clientsServiceName","name"],["clientsServiceDuration","duration_minutes"],["clientsServiceDay","max_day"],["clientsServiceWeek","max_week"],["clientsServiceMonth","max_month"],["clientsServiceYear","max_year"]])q(id).value=service?.[key]|| (key==="duration_minutes"?30:"");
      q("clientsServiceEnabled").checked=service?.enabled!==false;
      q("clientsServicePrice").value=service?.price===null || service?.price===undefined?"":String(service.price).replace(".",",");
    }
    function renderSettings() {
      q("clientsServiceList").replaceChildren(...scheduleConfig.services.map(service=>{
        const b=button("",()=>{if(!busy && (!serviceDirty || a.confirm("Porzucić niezapisane ustawienia usługi?")))fillService(service);},"clients-service-item");
        b.append(node("strong",`${service.name} · ${priceLabel(service.price)}`),node("span",`${service.duration_minutes} min · dzień ${service.max_day||"bez limitu"} · tydzień ${service.max_week||"bez limitu"} · miesiąc ${service.max_month||"bez limitu"} · rok ${service.max_year||"bez limitu"}${service.enabled?"":" · nieaktywna"}`));return b;
      }));renderServiceOptions();if(!hoursDirty)fillHours();setBusy(busy);
    }
    async function loadSettings() {
      const epoch=generation;
      try {
        const data=await rpc("satis_client_schedule_read");scheduleConfig={hours:data.hours||[],services:data.services||[]};scheduleReady=true;
        q("clientsScheduleSettingsNotice").textContent="";renderSettings();return true;
      } catch(e) {
        if(epoch!==generation)return false;
        scheduleReady=false;if(allowed()) {q("clientsScheduleSettingsNotice").textContent=e.message;setBusy(busy);}
        return false;
      }
    }
    async function writeSettings(kind,key,data,revision) {
      const fingerprint=JSON.stringify(["settings",kind,key,data,revision??null]);
      if(!operations.has(fingerprint))operations.set(fingerprint,a.id());
      await rpc("satis_client_schedule_settings_write",{p_request_id:operations.get(fingerprint),p_kind:kind,p_key:key,p_expected_revision:revision??null,p_data:data});
      operations.delete(fingerprint);const refreshed=await loadSettings();renderSchedule();
      notify(refreshed?"Ustawienia zapisane w bazie.":"Ustawienia zapisane, ale nie udało się odświeżyć ich widoku. Użyj Odśwież.",!refreshed);return refreshed;
    }
    async function open() {
      if (!allowed()) return clear();
      notify("Wczytywanie klientów…");
      try {
        setBusy(busy); await list(); getIndex(); renderList(); await loadSettings();await upcoming();
        notify(sourcesUnavailable ? "Karty klientów zostały wczytane, ale nie udało się odczytać powiązanych dokumentów. Odśwież dane aplikacji." : "", sourcesUnavailable);
      }
      catch (e) { if (allowed()) { notify(e.message,true); setBusy(false); } }
    }
    function refreshSources() {
      if (!allowed() || !a.active()) return;
      try { getIndex(); renderList(); renderLinks(); renderHistory(); if(detail)journey?.refresh(journeyContext()); }
      catch { notify("Nie udało się odczytać powiązanych dokumentów. Odśwież dane; zapisane karty nie zostały usunięte.",true); }
      if (sourcesUnavailable) notify("Nie udało się odczytać powiązanych dokumentów. Zapisane karty klientów pozostają dostępne.",true);
    }
    function clear() {
      a.closeDatePicker?.();q("clientsDialog")?.close?.();
      if(q("clientsDialogTitle"))q("clientsDialogTitle").textContent="Karta klienta";
      q("clientsDialog").dataset.locationTone="";
      setCardPanel("case");
      journey?.clear();
      clientWorkFilter="";for(const tile of q("clientsNotebook").querySelectorAll("[data-client-stage]"))tile.setAttribute("aria-pressed",String(tile.dataset.clientStage===""));
      clientDecisionFilter="";clientNfzFilter="";
      for(const tile of q("clientsNotebook").querySelectorAll("[data-client-follow-up-filter]"))tile.setAttribute("aria-pressed",String(tile.dataset.followUpChoice===""));
      generation++; listSequence++; detailSequence++; visitSequence++; clearTimeout(searchTimer); clearTimeout(pollTimer);
      profiles=[];visits=[];detail=null;operations.clear();sourceRows=null;index=sourceIndex([]);loaded=false;busy=false;missingSchema=false;newProfileId="";editingActivity=null;activityId="";profileDirty=false;activityDirty=false;
      sourceSearchMissing=false;selectedSources.clear();updateProfileSave();
      for (const id of ["clientsList","clientsSuggestions","clientCandidates","clientHistory","clientOperations","clientsVisitList"]) q(id)?.replaceChildren();
      q("clientsForm")?.reset(); q("clientActivityEditor")?.reset();
      for(const id of ["clientStreetName","clientHouseNumber","clientFlatNumber"])if(q(id))q(id).value="";
      q("clientsSearch").value="";q("clientsCard").hidden=true;q("clientsReminderBtn").hidden=true;notify("");
      for (const id of ["clientsCardTitle","clientIdentityWarning","clientsCount","clientCandidatesCount","clientAddressHint","clientsContactSummary"]) if(q(id))q(id).textContent="";
      q("clientCitySuggestions").replaceChildren(); autoCity="";autoPostal="";sourcesUnavailable=false;
      q("clientsSchedule").replaceChildren();q("clientsScheduleTitle").textContent="";q("clientsScheduleNotice").textContent="";q("clientsScheduleDate").value="";
      visitsLoaded=false;visitsFetchedAt="";scheduleAnchor=a.today?.()||localInput(new Date()).slice(0,10);
      resizeDrag=null;scheduleReady=false;scheduleConfig={hours:[],services:[]};editingService=null;newServiceId="";
      slotDrag=null;closeBooking(false,true);
      hoursDirty=false;serviceDirty=false;hoursRevision=null;
      q("clientsServiceForm").reset();q("clientsServiceList").replaceChildren();q("clientsOpeningRows").replaceChildren();
      q("clientVisitService").replaceChildren();q("clientVisitPrice").textContent="";q("clientsScheduleSettingsNotice").textContent="";
    }
    function startReminders() {
      clearTimeout(pollTimer);
      if (!allowed()) return;
      const epoch = generation;
      void upcoming().catch(() => {});
      pollTimer = setTimeout(function poll() {
        if (epoch !== generation || !allowed()) return;
        if (!d.hidden) void upcoming().catch(() => {});
        pollTimer=setTimeout(poll,300000);
      },300000);
    }
    function syncPostalCity() {
      const code = q("clientPostal").value, city = q("clientCity");
      const candidates = postalCities(code, a.postalEntries?.() || [], a.cityForPostal?.(code) || "");
      q("clientCitySuggestions").replaceChildren(...candidates.map(value => {const option=node("option");option.value=value;return option;}));
      if (!city.value || city.value === autoCity) {
        const value = candidates.length === 1 ? a.city(candidates[0]) : "";
        if (city.value !== value) { city.value = value; profileDirty = true; }
        autoCity = value;
      }
      q("clientAddressHint").textContent = candidates.length > 1 ? "Ten kod ma kilka miejscowości. Wybierz właściwą lub wpisz ją ręcznie."
        : candidates.length === 1 && city.value && normalized(city.value) !== normalized(candidates[0])
          ? `Sprawdź miejscowość: zapisane adresy dla ${code} wskazują ${candidates[0]}.`
          : /^\d{2}-\d{3}$/.test(code) && !candidates.length && !city.value ? "Nie znamy miejscowości dla tego kodu. Wpisz ją ręcznie." : "";
    }
    function normalizeContact() {
      syncStreetFields(false,true);
      const before = ["clientName","clientStreet","clientCity","clientPostal","clientPhone"].map(id=>q(id).value);
      q("clientName").value = a.person(q("clientName").value.trim());
      if(a.streetParts){q("clientStreetName").value=a.street(q("clientStreetName").value);syncStreetFields();}
      else q("clientStreet").value = a.street(q("clientStreet").value);
      q("clientCity").value = a.city(q("clientCity").value);
      const phone = phoneKey(q("clientPhone").value);
      if (!phone || /^\d{9}$/.test(phone)) q("clientPhone").value = a.phone(phone);
      syncPostalCity();
      const postal = q("clientPostal");
      if ((!postal.value || postal.value === autoPostal) && q("clientCity").value) {
        const suggested = a.postalCode?.(q("clientCity").value, q("clientStreet").value) || "";
        if (suggested) { postal.value = suggested; autoPostal = suggested; syncPostalCity(); }
        else if (autoPostal) {postal.value="";autoPostal="";syncPostalCity();}
      }
      if (before.some((value,i)=>value!==q(["clientName","clientStreet","clientCity","clientPostal","clientPhone"][i]).value)) profileDirty=true;
      updateProfileSave();
    }
    q("clientsSearch").addEventListener("input", () => {
      if (!allowed() || coreBusy()) return;
      clearTimeout(searchTimer); renderList(); searchTimer=setTimeout(() => {if(!coreBusy())void list().catch(e => {if(allowed())notify(e.message,true);});},250);
    });
    q("clientsArchived").addEventListener("change", () => {void guarded(() => list());});
    q("clientsRefresh").addEventListener("click", () => {void guarded(open);});
    q("clientsMore").addEventListener("click", () => {void guarded(() => list(true));});
    q("clientsNew").addEventListener("click", () => newCard());
    q("clientsForm").addEventListener("submit", event => {event.preventDefault();void guarded(saveProfile);});
    q("clientArchive").addEventListener("click", () => {void guarded(archive);});
    q("clientDelete").addEventListener("click", () => {void guarded(remove);});
    q("clientAddVisit").addEventListener("click", () => editActivity("VISIT"));
    q("clientAddNote").addEventListener("click", () => editActivity("NOTE"));
    q("clientActivityEditor").addEventListener("submit", event => {event.preventDefault();void guarded(saveActivity);});
    q("clientCancelActivity").addEventListener("click", () => {if(allowed()&&!coreBusy()&&(!activityDirty || a.confirm("Porzucić niezapisany wpis?"))){activityDirty=false;q("clientActivityEditor").hidden=true;q("clientActivityEditor").reset();}});
    q("clientsForm").addEventListener("input", () => {profileDirty=true;updateProfileSave();});
    q("clientsForm").addEventListener("change", () => {profileDirty=true;updateProfileSave();});
    q("clientActivityEditor").addEventListener("input", () => {activityDirty=true;});
    q("clientPostal").addEventListener("input", () => {const digits=q("clientPostal").value.replace(/\D/g,"").slice(0,5);q("clientPostal").value=digits.length>2?`${digits.slice(0,2)}-${digits.slice(2)}`:digits;autoPostal="";syncPostalCity();updateProfileSave();});
    for (const id of ["clientName","clientStreet","clientCity","clientPostal"]) q(id).addEventListener("blur", normalizeContact);
    q("clientCity").addEventListener("input", () => {autoCity="";});
    const pasteStreet = event => {
      const parts = a.addressParts(event.clipboardData?.getData("text") || "");
      if (!parts.street || !parts.city) return;
      event.preventDefault();
      q("clientStreet").value=parts.street;q("clientPostal").value=parts.postalCode||"";q("clientCity").value=parts.city;
      syncStreetFields(true);
      autoCity="";autoPostal="";profileDirty=true;normalizeContact();
    };
    q("clientStreet").addEventListener("paste",pasteStreet);
    q("clientStreetName")?.addEventListener("paste",pasteStreet);
    for(const id of ["clientStreetName","clientHouseNumber","clientFlatNumber"]){
      q(id)?.addEventListener("input",()=>syncStreetFields());
      q(id)?.addEventListener("blur",normalizeContact);
    }
    q("clientLocation").addEventListener("change", () => a.locationAccent(q("clientLocation")));
    q("clientVisitLocation").addEventListener("change", () => {
      a.locationAccent(q("clientVisitLocation"));scheduleLocation=q("clientVisitLocation").value;
      renderSchedule();
    });
    q("clientPhone").addEventListener("blur", () => {const phone=phoneKey(q("clientPhone").value);if(!phone || /^\d{9}$/.test(phone))q("clientPhone").value=a.phone(phone);});
    q("clientsPlaceFilter").addEventListener("click", event => {
      if(!allowed() || coreBusy())return;
      const b=event.target.closest("[data-client-place]");if(!b)return;clientLocation=b.dataset.clientPlace;
      q("clientsPlaceFilter").querySelectorAll("button").forEach(button=>button.setAttribute("aria-pressed",String(button===b)));renderList();renderVisits();void list().catch(e=>{if(allowed())notify(e.message,true);});
      scheduleLocation=clientLocation;renderSchedule();
    });
    q("clientTimelineFilters").addEventListener("click", event => {
      if(!allowed() || coreBusy())return;
      const b=event.target.closest("[data-client-timeline]");if(!b)return;timelineKind=b.dataset.clientTimeline;
      q("clientTimelineFilters").querySelectorAll("button").forEach(button=>button.setAttribute("aria-pressed",String(button===b)));renderHistory();
    });
    q("clientsReminderBtn").addEventListener("click", () => {if(allowed()&&!coreBusy()&&discard())a.navigate();});
    q("clientsScheduleViews").addEventListener("click",event=>{
      const b=event.target.closest("[data-schedule-view]");if(!b || !allowed() || coreBusy())return;
      scheduleView=b.dataset.scheduleView;renderSchedule();
    });
    q("clientsSchedulePlaces").addEventListener("click",event=>{
      const tile=event.target.closest("[data-schedule-place]");if(!tile || !allowed() || coreBusy())return;scheduleLocation=tile.dataset.schedulePlace;renderSchedule();
    });
    q("clientsBookingClose")?.addEventListener("click",()=>closeBooking());
    q("clientsBookingDialog")?.addEventListener("cancel",event=>{event.preventDefault();closeBooking();});
    q("clientsBookingSearch")?.addEventListener("input",()=>{
      if(!booking||!allowed()||coreBusy())return;
      booking.client=null;bookingChanged();bookingMessage();q("clientsBookingClient").textContent="Wybierz klienta z wyników wyszukiwania.";q("clientsBookingResults").replaceChildren();
      clearTimeout(bookingSearchTimer);const sequence=++bookingSequence;
      if(q("clientsBookingSearch").value.trim().length>=2)bookingSearchTimer=setTimeout(()=>void searchBookingClients(sequence),250);
    });
    q("clientsBookingService")?.addEventListener("change",()=>{
      if(!booking||!allowed()||coreBusy())return;bookingChanged();bookingMessage();
      const service=scheduleConfig.services.find(item=>item.id===q("clientsBookingService").value&&item.enabled);
      q("clientsBookingPrice").textContent=service?`Cena brutto: ${priceLabel(service.price)} · standardowy czas: ${service.duration_minutes} min`:"";
    });
    for(const id of ["clientsBookingFrom","clientsBookingTo"]){
      q(id)?.addEventListener("input",()=>{if(booking&&allowed()&&!coreBusy()){bookingChanged();bookingDuration();bookingMessage();renderBookingTimes();}});
      q(`${id}Options`)?.addEventListener("keydown",event=>{
        if(!booking||!allowed()||coreBusy()||!["ArrowUp","ArrowDown","PageUp","PageDown","Home","End"].includes(event.key))return;
        const choices=[...q(`${id}Options`).querySelectorAll("button")],index=choices.indexOf(event.target);if(index<0)return;
        event.preventDefault();const next=event.key==="Home"?0:event.key==="End"?choices.length-1:index+({ArrowUp:-1,ArrowDown:1,PageUp:-5,PageDown:5}[event.key]);
        choices[Math.max(0,Math.min(choices.length-1,next))]?.click();
      });
    }
    q("clientsBookingForm")?.addEventListener("submit",event=>{event.preventDefault();void guarded(saveBooking);});
    q("clientsOpeningPlace").value=a.station();
    q("clientsOpeningPlace").addEventListener("change",()=>{
      if(!allowed() || coreBusy())return;
      if(hoursDirty && !a.confirm("Porzucić niezapisane godziny otwarcia?")){q("clientsOpeningPlace").value=hoursPlace;return;}fillHours();
    });
    q("clientsOpeningForm").addEventListener("input",()=>{hoursDirty=true;});
    q("clientsServiceForm").addEventListener("input",()=>{serviceDirty=true;});
    q("clientsOpeningForm").addEventListener("submit",event=>{event.preventDefault();void guarded(async()=>{
      if(!scheduleReady)return;
      const location=q("clientsOpeningPlace").value,days=Array.from({length:7},(_,i)=>({
        closed:q("clientsOpeningRows").querySelector(`[data-hours-closed="${i}"]`).checked,
        from:q("clientsOpeningRows").querySelector(`[data-hours-from="${i}"]`).value,
        to:q("clientsOpeningRows").querySelector(`[data-hours-to="${i}"]`).value}));
      if(days.some(day=>!day.closed && (!day.from || !day.to || day.from>=day.to)))throw new Error("Godzina otwarcia musi być wcześniejsza od zamknięcia.");
      if(await writeSettings("HOURS",location,{days},hoursRevision)){hoursDirty=false;fillHours();}
    });});
    q("clientsServiceNew").addEventListener("click",()=>{if(allowed() && !coreBusy() && (!serviceDirty || a.confirm("Porzucić niezapisane ustawienia usługi?")))fillService();});
    q("clientsServiceForm").addEventListener("submit",event=>{event.preventDefault();void guarded(async()=>{
      if(!scheduleReady)return;
      const data={name:q("clientsServiceName").value.trim(),price:parsePrice(q("clientsServicePrice").value),duration_minutes:Number(q("clientsServiceDuration").value),enabled:q("clientsServiceEnabled").checked};
      for(const [id,key]of [["clientsServiceDay","max_day"],["clientsServiceWeek","max_week"],["clientsServiceMonth","max_month"],["clientsServiceYear","max_year"]])data[key]=Number(q(id).value)||0;
      if(!data.name || data.duration_minutes<5 || data.duration_minutes>240)throw new Error("Podaj nazwę i czas usługi od 5 do 240 minut.");
      const id=editingService?.id||newServiceId||(newServiceId=a.id());
      if(await writeSettings("SERVICE",id,data,editingService?.revision))fillService(scheduleConfig.services.find(service=>service.id===id));
    });});
    q("clientVisitService").addEventListener("change",()=>{
      const service=scheduleConfig.services.find(item=>item.id===q("clientVisitService").value);
      renderVisitPrice();
      if(service){q("clientVisitDuration").value=String(service.duration_minutes);q("clientActivityTitle").value=service.name;activityDirty=true;renderSchedule();}
    });
    q("clientVisitDuration").addEventListener("change",renderSchedule);
    q("clientsScheduleDate").addEventListener("change",()=>{
      if(!allowed() || coreBusy())return;const day=a.isoDate(q("clientsScheduleDate").value);
      try{scheduleRange(scheduleView,day);scheduleAnchor=day;renderSchedule();}catch{notify("Wybierz prawidłową datę harmonogramu.",true);}
    });
    function moveSchedule(direction) {
      if(!allowed() || coreBusy())return;
      if(scheduleView==="month") {
        const date=new Date(`${scheduleAnchor.slice(0,7)}-01T12:00:00`);date.setMonth(date.getMonth()+direction);scheduleAnchor=localInput(date).slice(0,10);
      } else scheduleAnchor=shiftDay(scheduleAnchor,direction*(scheduleView==="week"?7:scheduleView==="three"?3:1));
      renderSchedule();
    }
    q("clientsSchedulePrev").addEventListener("click",()=>moveSchedule(-1));
    q("clientsScheduleNext").addEventListener("click",()=>moveSchedule(1));
    q("clientsScheduleToday").addEventListener("click",()=>{if(allowed()&&!coreBusy()){scheduleAnchor=a.today?.()||localInput(new Date()).slice(0,10);renderSchedule();}});
    a.onBeforeUnload?.(event => {if(allowed() && (profileDirty || activityDirty || hoursDirty || serviceDirty || journey?.dirty() || booking?.dirty)){event.preventDefault();event.returnValue="";}});
    const filterHost=q("clientsNotebook").querySelector?.(".clients-toolbar");
    if(filterHost){const filters=node("div","","pcpr-tab-group clients-work-filters");filters.setAttribute("role","group");filters.setAttribute("aria-label","Sprawy do załatwienia");
      for(const [value,label]of [["","Wszystkie"],["CONTACT","Do kontaktu"],["NFZ","Zlecenie"],["VISIT","Wizyta"],["PICKUP","Do odbioru"],["OVERDUE","Zaległe"]]){
        const tile=button(label,()=>void guarded(async()=>{clientWorkFilter=value;for(const control of filters.querySelectorAll("button"))control.setAttribute("aria-pressed",String(control.dataset.clientStage===value));await list();}),"pcpr-tab");
        tile.dataset.clientStage=value;tile.setAttribute("aria-pressed",String(value===""));filters.append(tile);
      }filterHost.append(filters);
      const followUp=node("div","","clients-follow-up-filters");
      for(const [key,label,options]of [
        ["decision","Decyzja klienta",[["","Wszystkie"],["DECIDED","Zdecydowany na zakup"],["DECLINED","Rezygnuje"],["RETESTING","Testuje kolejny aparat"],["NONE","Brak informacji"]]],
        ["nfz","Wniosek NFZ",[["","Wszystkie"],["WAITING","Oczekuje na wniosek"],["READY","Ma wniosek"],["NONE","Brak informacji"]]]
      ]){
        const field=node("div","","clients-follow-up-field"),tiles=node("div","","pcpr-tab-group");
        tiles.setAttribute("role","group");tiles.setAttribute("aria-label",label);field.append(node("span",label));
        for(const [value,text]of options){
          const tile=button(text,()=>void guarded(async()=>{
            if(key==="decision")clientDecisionFilter=value;else clientNfzFilter=value;
            for(const control of tiles.querySelectorAll("button"))control.setAttribute("aria-pressed",String(control.dataset.followUpChoice===value));
            notify("Filtrowanie klientów…");await list();notify("");
          }),"pcpr-tab");
          tile.dataset.clientFollowUpFilter=key;tile.dataset.followUpChoice=value;tile.setAttribute("aria-pressed",String(value===""));tiles.append(tile);
        }
        field.append(tiles);followUp.append(field);
      }
      followUp.title="Decyzja i NFZ z najnowszej umowy powiązanej z kartą klienta";filterHost.append(followUp);
    }
    setBusy(false);
    return {open,clear,refreshSources,startReminders,events:(from,to)=>allowed()?visitEvents(visits,from,to):[],
      close:()=>closeCard(),canLeave:()=>closeCard(),select: id => guarded(() => select(id))};
  }
  return {normalized,phoneKey,postalCities,sourceKey,sourceIndex,suggestions,linkedTimeline,visitEvents,localInput,visitStart,shiftDay,scheduleRange,scheduleDayVisits,openingForDay,resizedDuration,selectedTimeRange,parsePrice,priceLabel,nonworkingDay,profilePayload,create};
});
