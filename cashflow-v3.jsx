import { useState, useMemo, useRef } from "react";

// ─── CONSTANTS ─────────────────────────────────────────────────────────────
const PRIORITY_CONFIG = {
  critical: { color: "#f87171", bg: "#450a0a22", label: "Critical", dot: "#ef4444" },
  important: { color: "#fbbf24", bg: "#45170a22", label: "Important", dot: "#f59e0b" },
  flexible:  { color: "#94a3b8", bg: "#1e293b44", label: "Flexible",  dot: "#64748b" },
};

// Ordinal suffix helper
function ord(n) {
  const s = ["th","st","nd","rd"], v = n % 100;
  return n + (s[(v-20)%10] || s[v] || s[0]);
}

// INITIAL EXPENSES — templates only, user can edit/delete any
const INITIAL_EXPENSES = [
  { id:"e1",  name:"Rent",        amount:1250.00, day:3,  priority:"critical",  category:"Housing"       },
  { id:"e2",  name:"Road Tax",    amount:17.06,   day:2,  priority:"critical",  category:"Transport"     },
  { id:"e3",  name:"Loan",        amount:85.00,   day:6,  priority:"critical",  category:"Debt"          },
  { id:"e4",  name:"Sky",         amount:33.00,   day:15, priority:"flexible",  category:"Subscriptions" },
  { id:"e5",  name:"Vodafone",    amount:39.50,   day:17, priority:"important", category:"Utilities"     },
  { id:"e6",  name:"Water Bill",  amount:93.93,   day:25, priority:"important", category:"Utilities"     },
  { id:"e7",  name:"Tesco Loan",  amount:183.10,  day:26, priority:"critical",  category:"Debt"          },
  { id:"e8",  name:"Car Payment", amount:243.00,  day:27, priority:"critical",  category:"Transport"     },
  { id:"e9",  name:"Insurance",   amount:104.34,  day:28, priority:"critical",  category:"Insurance"     },
  { id:"e10", name:"IKEA",        amount:87.00,   day:31, priority:"important", category:"Debt"          },
  { id:"e11", name:"Council Tax", amount:163.00,  day:31, priority:"critical",  category:"Tax"           },
];

// ─── UTILITIES ─────────────────────────────────────────────────────────────
const gbp     = (n) => `£${Math.abs(n).toLocaleString("en-GB",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const todayD  = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };
const addDays = (d,n) => { const x = new Date(d); x.setDate(x.getDate()+n); return x; };
const fmt     = (d) => new Date(d).toLocaleDateString("en-GB",{day:"numeric",month:"short"});
const isoDate = (d=new Date()) => { const x = new Date(d); x.setHours(12,0,0,0); return x.toISOString().split("T")[0]; };
const uid     = () => Math.random().toString(36).slice(2,9);
const avg     = (arr) => arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : null;

// Last day of a month (handles day=31 = "last day")
function resolveDay(day, year, month) {
  if (day === 31) return new Date(year, month+1, 0).getDate();
  return day;
}

// Next due date for a bill (from "from" date, exclusive — gives next occurrence)
function nextDue(day, from = todayD()) {
  const f = new Date(from); f.setHours(0,0,0,0);
  // Try this month
  const thisMonthDay = resolveDay(day, f.getFullYear(), f.getMonth());
  const candidate = new Date(f.getFullYear(), f.getMonth(), thisMonthDay);
  if (candidate > f) return candidate;
  // Next month
  const nm = new Date(f.getFullYear(), f.getMonth()+1, 1);
  return new Date(nm.getFullYear(), nm.getMonth(), resolveDay(day, nm.getFullYear(), nm.getMonth()));
}

function daysUntilNext(day) {
  const t = todayD();
  const nd = nextDue(day, t);
  return Math.round((nd - t) / 86400000);
}

// Advance a due date by one billing cycle (monthly)
function nextCycleDate(currentDueISO) {
  const d = new Date(currentDueISO + "T12:00:00");
  d.setMonth(d.getMonth() + 1);
  return isoDate(d);
}

// ─── FORECAST ENGINE ────────────────────────────────────────────────────────
function buildForecast({ balance, expenses, incomeHistory, groceryHistory, energyHistory, paidHistory, daysAhead=90 }) {
  const hasIncome  = incomeHistory.length >= 1;
  const hasGrocery = groceryHistory.length >= 1;
  const hasEnergy  = energyHistory.length >= 1;

  const avgIncome  = hasIncome  ? avg(incomeHistory.map(e=>e.amount))  : null;
  const avgGrocery = hasGrocery ? avg(groceryHistory.map(e=>e.amount)) : null;
  const avgEnergy  = hasEnergy  ? avg(energyHistory.map(e=>e.amount))  : null;

  const start = todayD();
  const timeline = [];
  let running = balance;

  for (let d = 0; d < daysAhead; d++) {
    const date = addDays(start, d);
    const dom = date.getDate();
    const dow = date.getDay();
    const events = [];

    // Fixed monthly bills — use their nextDueDate, which respects paid cycle
    for (const exp of expenses) {
      // exp.nextDueISO is the next due date string; if absent fall back to day calc
      const dueDate = exp.nextDueISO
        ? new Date(exp.nextDueISO + "T12:00:00")
        : (() => {
            const dd = resolveDay(exp.day, date.getFullYear(), date.getMonth());
            return new Date(date.getFullYear(), date.getMonth(), dd);
          })();
      const dueDom = dueDate.getDate();
      const dueMon = dueDate.getMonth();
      const dueYr  = dueDate.getFullYear();
      if (date.getDate()===dueDom && date.getMonth()===dueMon && date.getFullYear()===dueYr) {
        running -= exp.amount;
        events.push({ type:"expense", label:exp.name, amount:exp.amount, priority:exp.priority, id:exp.id });
      }
    }

    if (dom===8 && avgEnergy!==null) {
      running -= avgEnergy;
      events.push({ type:"expense", label:"Octopus Energy (est.)", amount:avgEnergy, priority:"important", variable:true });
    }
    if (dow===1 && avgGrocery!==null && d>0) {
      running -= avgGrocery;
      events.push({ type:"expense", label:"Groceries (est.)", amount:avgGrocery, priority:"important", variable:true });
    }
    if (dow===4 && d>0 && avgIncome!==null) {
      running += avgIncome;
      events.push({ type:"income", label:"Weekly Income (est.)", amount:avgIncome });
    }

    timeline.push({ date, balance:running, events, day:d });
  }

  return { timeline, avgIncome, avgGrocery, avgEnergy, hasIncome, hasGrocery, hasEnergy };
}

// ─── SHARED STYLES ─────────────────────────────────────────────────────────
const inputStyle = {
  width:"100%", background:"#1e293b", border:"1px solid #334155", borderRadius:10,
  padding:"10px 12px", color:"#f1f5f9", fontSize:14, outline:"none", fontFamily:"inherit"
};

function Field({ label, children }) {
  return (
    <div>
      <div style={{fontSize:11,color:"#64748b",marginBottom:6,fontWeight:600,letterSpacing:"0.05em",textTransform:"uppercase"}}>{label}</div>
      {children}
    </div>
  );
}

// ─── SPARKLINE ─────────────────────────────────────────────────────────────
function Sparkline({ data, width=340, height=52 }) {
  if (!data || data.length < 2) return (
    <div style={{height,display:"flex",alignItems:"center",justifyContent:"center"}}>
      <span style={{fontSize:11,color:"#1e293b"}}>— chart builds as you add data —</span>
    </div>
  );
  const vals = data.map(d=>d.balance);
  const min = Math.min(...vals), max = Math.max(...vals);
  const range = max-min || 1;
  const pts = vals.map((v,i)=>{
    const x = (i/(vals.length-1))*width;
    const y = height-((v-min)/range)*(height-10)-5;
    return `${x},${y}`;
  });
  const path = "M"+pts.join(" L");
  return (
    <svg width={width} height={height} style={{overflow:"visible",display:"block"}}>
      <defs>
        <linearGradient id="sg2" x1="0" y1="0" x2="1" y2="0">
          {vals.map((v,i)=>(
            <stop key={i} offset={`${(i/(vals.length-1))*100}%`}
              stopColor={v<0?"#ef4444":v<300?"#f59e0b":"#10b981"}/>
          ))}
        </linearGradient>
        <linearGradient id="sfill2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.12"/>
          <stop offset="100%" stopColor="#10b981" stopOpacity="0"/>
        </linearGradient>
      </defs>
      {min<0&&(()=>{
        const zy = height-(0-min)/range*(height-10)-5;
        return <line x1="0" y1={zy} x2={width} y2={zy} stroke="#ef444428" strokeWidth="1" strokeDasharray="3 2"/>;
      })()}
      <path d={`${path} L${width},${height} L0,${height} Z`} fill="url(#sfill2)"/>
      <path d={path} fill="none" stroke="url(#sg2)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

// ─── MODALS ─────────────────────────────────────────────────────────────────
function BottomSheet({ onClose, children }) {
  return (
    <div style={{position:"fixed",inset:0,background:"#000000d0",zIndex:100,display:"flex",alignItems:"flex-end"}} onClick={onClose}>
      <div style={{background:"#0f1623",borderRadius:"22px 22px 0 0",padding:"22px 20px 40px",width:"100%",maxWidth:430,margin:"0 auto",maxHeight:"90vh",overflowY:"auto"}}
        onClick={e=>e.stopPropagation()}>
        <div style={{width:36,height:4,background:"#334155",borderRadius:2,margin:"0 auto 20px"}}/>
        {children}
      </div>
    </div>
  );
}

// Edit/Add expense modal
function ExpenseModal({ expense, onSave, onDelete, onPaid, onClose }) {
  const isNew = !expense?.id;
  const [name,     setName]     = useState(expense?.name     || "");
  const [amount,   setAmount]   = useState(expense?.amount?.toString() || "");
  const [day,      setDay]      = useState(expense?.day?.toString()    || "1");
  const [priority, setPriority] = useState(expense?.priority || "important");
  const [category, setCategory] = useState(expense?.category || "Other");

  const handleSave = () => {
    const amt = parseFloat(amount); const d = parseInt(day);
    if (!name.trim()||isNaN(amt)||amt<=0||isNaN(d)||d<1||d>31) return;
    onSave({ id:expense?.id||uid(), name:name.trim(), amount:amt, day:d, priority, category,
             nextDueISO: expense?.nextDueISO || null });
  };

  return (
    <BottomSheet onClose={onClose}>
      <div style={{fontSize:16,fontWeight:700,marginBottom:20,color:"#f1f5f9"}}>
        {isNew?"Add Bill":"Edit Bill"}
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <Field label="Name">
          <input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Netflix" style={inputStyle}/>
        </Field>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
          <Field label="Amount (£)">
            <input type="number" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00" style={inputStyle}/>
          </Field>
          <Field label="Day of Month">
            <input type="number" value={day} onChange={e=>setDay(e.target.value)} placeholder="1–31" min="1" max="31" style={inputStyle}/>
          </Field>
        </div>
        <Field label="Priority">
          <div style={{display:"flex",gap:8}}>
            {["critical","important","flexible"].map(p=>(
              <button key={p} onClick={()=>setPriority(p)}
                style={{flex:1,padding:"8px 4px",borderRadius:10,border:`1px solid ${priority===p?PRIORITY_CONFIG[p].dot:"#1e293b"}`,background:priority===p?PRIORITY_CONFIG[p].dot+"22":"transparent",color:priority===p?PRIORITY_CONFIG[p].color:"#475569",fontSize:11,fontWeight:600,cursor:"pointer",textTransform:"capitalize",fontFamily:"inherit"}}>
                {p}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Category">
          <select value={category} onChange={e=>setCategory(e.target.value)} style={{...inputStyle,background:"#1e293b"}}>
            {["Housing","Transport","Debt","Utilities","Subscriptions","Insurance","Tax","Food","Other"].map(c=>(
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </Field>
      </div>
      <div style={{display:"flex",gap:10,marginTop:20}}>
        {!isNew&&(
          <>
            <button onClick={()=>onDelete(expense.id)}
              style={{padding:"13px 14px",borderRadius:12,border:"1px solid #7f1d1d",background:"#450a0a",color:"#fca5a5",fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}}>
              Delete
            </button>
            <button onClick={()=>onPaid(expense.id)}
              style={{padding:"13px 14px",borderRadius:12,border:"1px solid #064e3b",background:"#022c22",color:"#6ee7b7",fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}}>
              ✓ Paid
            </button>
          </>
        )}
        <button onClick={handleSave}
          style={{flex:1,padding:"13px 16px",borderRadius:12,border:"none",background:"#10b981",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
          {isNew?"Add Bill":"Save"}
        </button>
      </div>
    </BottomSheet>
  );
}

// Edit income entry modal
function EditIncomeModal({ entry, onSave, onDelete, onClose }) {
  const [amount, setAmount] = useState(entry.amount.toString());
  const [date,   setDate]   = useState(entry.date);

  const handleSave = () => {
    const amt = parseFloat(amount);
    if (isNaN(amt)||amt<=0) return;
    onSave({ ...entry, amount:amt, date });
  };

  return (
    <BottomSheet onClose={onClose}>
      <div style={{fontSize:16,fontWeight:700,marginBottom:6,color:"#f1f5f9"}}>Edit Income Entry</div>
      <div style={{fontSize:12,color:"#64748b",marginBottom:20}}>Changes update your balance and forecast immediately.</div>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <Field label="Amount (£)">
          <div style={{position:"relative"}}>
            <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"#64748b"}}>£</span>
            <input type="number" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"
              style={{...inputStyle,paddingLeft:26}} autoFocus/>
          </div>
        </Field>
        <Field label="Date">
          <input type="date" value={date} onChange={e=>setDate(e.target.value)} style={inputStyle}/>
        </Field>
      </div>
      <div style={{display:"flex",gap:10,marginTop:20}}>
        <button onClick={()=>onDelete(entry.id)}
          style={{padding:"13px 14px",borderRadius:12,border:"1px solid #7f1d1d",background:"#450a0a",color:"#fca5a5",fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}}>
          Delete
        </button>
        <button onClick={handleSave}
          style={{flex:1,padding:"13px 16px",borderRadius:12,border:"none",background:"#10b981",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
          Save Changes
        </button>
      </div>
    </BottomSheet>
  );
}

// Add income modal
function AddIncomeModal({ onSave, onClose }) {
  const [amount, setAmount] = useState("");
  const [date,   setDate]   = useState(isoDate());

  const handleSave = () => {
    const amt = parseFloat(amount);
    if (isNaN(amt)||amt<=0) return;
    onSave({ id:uid(), amount:amt, date });
    onClose();
  };

  return (
    <BottomSheet onClose={onClose}>
      <div style={{fontSize:16,fontWeight:700,marginBottom:6,color:"#f1f5f9"}}>💷 Log Weekly Income</div>
      <div style={{fontSize:12,color:"#64748b",marginBottom:20}}>Your balance updates immediately. This entry is editable and deletable.</div>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <Field label="Amount Received (£)">
          <div style={{position:"relative"}}>
            <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"#64748b"}}>£</span>
            <input type="number" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"
              style={{...inputStyle,paddingLeft:26}} autoFocus/>
          </div>
        </Field>
        <Field label="Date">
          <input type="date" value={date} onChange={e=>setDate(e.target.value)} style={inputStyle}/>
        </Field>
      </div>
      <button onClick={handleSave}
        style={{width:"100%",marginTop:20,padding:"14px",borderRadius:12,border:"none",background:"#10b981",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
        Add to Balance
      </button>
    </BottomSheet>
  );
}

// Add variable expense modal (grocery / energy)
function AddVariableModal({ varType, onSave, onClose }) {
  const [amount, setAmount] = useState("");
  const [date,   setDate]   = useState(isoDate());
  const cfg = varType==="energy"
    ? { label:"Octopus Energy Bill", icon:"⚡", color:"#a78bfa" }
    : { label:"Grocery Shop",        icon:"🛒", color:"#fbbf24" };

  const handleSave = () => {
    const amt = parseFloat(amount);
    if (isNaN(amt)||amt<=0) return;
    onSave({ id:uid(), amount:amt, date });
    onClose();
  };

  return (
    <BottomSheet onClose={onClose}>
      <div style={{fontSize:16,fontWeight:700,marginBottom:6,color:"#f1f5f9"}}>{cfg.icon} Add {cfg.label}</div>
      <div style={{fontSize:12,color:"#64748b",marginBottom:20}}>Stored in history. Builds your forecast average over time.</div>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <Field label="Amount (£)">
          <div style={{position:"relative"}}>
            <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"#64748b"}}>£</span>
            <input type="number" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"
              style={{...inputStyle,paddingLeft:26}}/>
          </div>
        </Field>
        <Field label="Date">
          <input type="date" value={date} onChange={e=>setDate(e.target.value)} style={inputStyle}/>
        </Field>
      </div>
      <button onClick={handleSave}
        style={{width:"100%",marginTop:20,padding:"14px",borderRadius:12,border:"none",background:cfg.color,color:"#07090f",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
        Save Entry
      </button>
    </BottomSheet>
  );
}

// ─── HEALTH BADGE ──────────────────────────────────────────────────────────
function getHealth(balance, riskDates, hasEnoughData) {
  if (!hasEnoughData) return { level:"unknown", label:"Add Data",  color:"#64748b", bg:"#0f172a",  accent:"#94a3b8" };
  if (riskDates.length>0&&riskDates[0].day<14)
    return { level:"critical", label:"At Risk",  color:"#ef4444", bg:"#1c0505",  accent:"#fca5a5" };
  if (riskDates.length>0||balance<250)
    return { level:"warning",  label:"Caution",  color:"#f59e0b", bg:"#1c0f05",  accent:"#fcd34d" };
  return   { level:"safe",     label:"Safe",     color:"#10b981", bg:"#051c12",  accent:"#6ee7b7" };
}

// ─── SHARED LAYOUT ATOMS ───────────────────────────────────────────────────
function Card({ children, style={} }) {
  return <div style={{background:"#0d1420",border:"1px solid #1e293b",borderRadius:16,padding:"16px",...style}}>{children}</div>;
}
function Row({ children, style={} }) {
  return <div style={{display:"flex",alignItems:"center",gap:8,...style}}>{children}</div>;
}
function SectionTitle({ icon, title }) {
  return <Row><span style={{fontSize:16}}>{icon}</span><span style={{fontSize:14,fontWeight:700,color:"#f1f5f9"}}>{title}</span></Row>;
}
function InfoRow({ label, value, valueColor }) {
  return (
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
      <span style={{fontSize:12,color:"#64748b"}}>{label}</span>
      <span style={{fontSize:14,fontWeight:700,fontFamily:"'JetBrains Mono',monospace",color:valueColor||"#f1f5f9"}}>{value}</span>
    </div>
  );
}
function StatBox({ label, value, color }) {
  return (
    <div style={{background:"#0a0f1a",borderRadius:12,padding:"11px 14px"}}>
      <div style={{fontSize:9,color:"#475569",textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:4}}>{label}</div>
      <div style={{fontSize:16,fontWeight:800,fontFamily:"'JetBrains Mono',monospace",color:color||"#f1f5f9"}}>{value}</div>
    </div>
  );
}
function EmptyState({ icon, message }) {
  return (
    <Card style={{padding:"32px 20px",textAlign:"center",border:"1px dashed #1e293b"}}>
      <div style={{fontSize:30,marginBottom:10}}>{icon}</div>
      <div style={{fontSize:13,color:"#475569",lineHeight:1.7}}>{message}</div>
    </Card>
  );
}
function PriorityDot({ priority }) {
  return <div style={{width:7,height:7,borderRadius:"50%",background:PRIORITY_CONFIG[priority]?.dot||"#64748b",flexShrink:0}}/>;
}
function StatusChip({ text, color }) {
  return <div style={{fontSize:9,color,background:color+"22",borderRadius:5,padding:"2px 6px",textTransform:"uppercase",letterSpacing:"0.06em",fontWeight:700}}>{text}</div>;
}

// ─── MAIN APP ──────────────────────────────────────────────────────────────
export default function App() {
  // ── Core state ──
  const [balance,        setBalance]        = useState(null);
  const [balanceInput,   setBalanceInput]   = useState("");
  const [expenses,       setExpenses]       = useState(INITIAL_EXPENSES);
  const [paidHistory,    setPaidHistory]    = useState([]); // { ...expense, paidOn, paidCycle }
  const [incomeHistory,  setIncomeHistory]  = useState([]);
  const [groceryHistory, setGroceryHistory] = useState([]);
  const [energyHistory,  setEnergyHistory]  = useState([]);

  const [activeTab,  setActiveTab]  = useState("dashboard");
  const [modal,      setModal]      = useState(null);
  const [simAmount,  setSimAmount]  = useState("");
  const [editingBal, setEditingBal] = useState(false);
  const [newBal,     setNewBal]     = useState("");

  // ── Forecast ──
  const forecast = useMemo(() => {
    if (balance===null) return null;
    return buildForecast({ balance, expenses, incomeHistory, groceryHistory, energyHistory, paidHistory });
  }, [balance, expenses, incomeHistory, groceryHistory, energyHistory, paidHistory]);

  const riskDates    = useMemo(()=>forecast?forecast.timeline.filter(t=>t.balance<0):[], [forecast]);
  const hasData      = useMemo(()=>balance!==null&&incomeHistory.length>=1, [balance,incomeHistory]);
  const health       = useMemo(()=>getHealth(balance,riskDates,hasData), [balance,riskDates,hasData]);
  const totalMonthly = useMemo(()=>
    expenses.reduce((s,e)=>s+e.amount,0) +
    (forecast?.avgEnergy||0) +
    (forecast?.avgGrocery?forecast.avgGrocery*4.33:0),
    [expenses,forecast]);

  const minWeeklyIncome = useMemo(()=>{
    if (balance===null) return null;
    const start = todayD(); let totalOut=0;
    for (let d=0;d<30;d++) {
      const date=addDays(start,d);
      const dom=date.getDate(), dow=date.getDay();
      for (const exp of expenses) {
        const dueDate = exp.nextDueISO
          ? new Date(exp.nextDueISO+"T12:00:00")
          : (()=>{const dd=resolveDay(exp.day,date.getFullYear(),date.getMonth());return new Date(date.getFullYear(),date.getMonth(),dd);})();
        if (date.getDate()===dueDate.getDate()&&date.getMonth()===dueDate.getMonth()&&date.getFullYear()===dueDate.getFullYear())
          totalOut+=exp.amount;
      }
      if (dom===8&&forecast?.avgEnergy) totalOut+=forecast.avgEnergy;
      if (dow===1&&forecast?.avgGrocery) totalOut+=forecast.avgGrocery;
    }
    return Math.max(0,totalOut-balance)/4.3;
  },[balance,expenses,forecast]);

  const simResult = useMemo(()=>{
    if (!simAmount||balance===null) return null;
    const amt=parseFloat(simAmount);
    if (isNaN(amt)||amt<=0) return null;
    const sf=buildForecast({balance:balance+amt,expenses,
      incomeHistory:[...incomeHistory,{id:"sim",amount:amt,date:isoDate()}],
      groceryHistory,energyHistory,paidHistory,daysAhead:60});
    const risk=sf.timeline.filter(t=>t.balance<0);
    return {safe:risk.length===0||risk[0].day>21,firstRisk:risk[0]||null,amt};
  },[simAmount,balance,expenses,incomeHistory,groceryHistory,energyHistory,paidHistory]);

  // ── Handlers ──
  const handleSetBalance = ()=>{
    const a=parseFloat(balanceInput); if(isNaN(a)) return;
    setBalance(a); setBalanceInput("");
  };
  const handleUpdateBalance = ()=>{
    const a=parseFloat(newBal); if(!isNaN(a)) setBalance(a);
    setEditingBal(false); setNewBal("");
  };

  // Income: add (balance += amount)
  const handleAddIncome = (entry)=>{
    setBalance(b=>(b||0)+entry.amount);
    setIncomeHistory(h=>[...h,entry]);
  };
  // Income: edit (adjust balance delta)
  const handleEditIncome = (updated)=>{
    setIncomeHistory(h=>{
      const old=h.find(e=>e.id===updated.id);
      if (old) setBalance(b=>(b||0)-old.amount+updated.amount);
      return h.map(e=>e.id===updated.id?updated:e);
    });
    setModal(null);
  };
  // Income: delete (balance -= amount)
  const handleDeleteIncome = (id)=>{
    setIncomeHistory(h=>{
      const old=h.find(e=>e.id===id);
      if (old) setBalance(b=>(b||0)-old.amount);
      return h.filter(e=>e.id!==id);
    });
    setModal(null);
  };

  // Expense: save/update
  const handleSaveExpense = (exp)=>{
    setExpenses(prev=>{
      const idx=prev.findIndex(e=>e.id===exp.id);
      if (idx>=0){const n=[...prev];n[idx]=exp;return n;}
      return [...prev,exp];
    });
    setModal(null);
  };
  // Expense: delete permanently
  const handleDeleteExpense = (id)=>{
    setExpenses(prev=>prev.filter(e=>e.id!==id));
    setModal(null);
  };
  // Expense: mark paid → archive + regenerate next cycle
  const handlePaidExpense = (id)=>{
    setExpenses(prev=>{
      const exp=prev.find(e=>e.id===id);
      if (!exp) return prev;
      // Archive this payment
      const paidDate = isoDate();
      const currentDue = exp.nextDueISO || isoDate(nextDue(exp.day));
      setPaidHistory(ph=>[...ph,{
        ...exp,
        paidOn: paidDate,
        paidCycle: currentDue,
      }]);
      // Advance to next cycle
      const nextCycle = nextCycleDate(currentDue);
      return prev.map(e=>e.id===id?{...e,nextDueISO:nextCycle}:e);
    });
    setModal(null);
  };

  // Bills sorted by next due date ascending
  const billsSorted = useMemo(()=>{
    return [...expenses].sort((a,b)=>{
      const da = a.nextDueISO ? new Date(a.nextDueISO+"T12:00:00") : nextDue(a.day);
      const db = b.nextDueISO ? new Date(b.nextDueISO+"T12:00:00") : nextDue(b.day);
      return da-db;
    });
  },[expenses]);

  // Next bills for dashboard
  const nextBillsDash = useMemo(()=>{
    return billsSorted.filter(e=>e.priority==="critical"||e.priority==="important").slice(0,5).map(e=>{
      const due = e.nextDueISO ? new Date(e.nextDueISO+"T12:00:00") : nextDue(e.day);
      const days = Math.round((due-todayD())/86400000);
      return {...e,due,daysAway:days};
    });
  },[billsSorted]);

  const safeFor = useMemo(()=>{
    if (!forecast) return null;
    const tight=forecast.timeline.find(t=>t.balance<200);
    return tight?tight.day:"45+";
  },[forecast]);

  const spark = forecast?.timeline.slice(0,45)||[];

  // ── Render ──
  return (
    <div style={{fontFamily:"'Syne','Helvetica Neue',sans-serif",background:"#07090f",minHeight:"100vh",color:"#f1f5f9",maxWidth:430,margin:"0 auto",paddingBottom:100}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Syne:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        ::-webkit-scrollbar{display:none;}
        input,select,button{font-family:inherit;}
        input[type=number]::-webkit-inner-spin-button{-webkit-appearance:none;}
        input[type=date]::-webkit-calendar-picker-indicator{filter:invert(0.5);}
        @keyframes fadeUp{from{opacity:0;transform:translateY(10px);}to{opacity:1;transform:translateY(0);}}
        @keyframes blink{0%,100%{opacity:1;}50%{opacity:0.3;}}
        .fu{animation:fadeUp 0.28s ease both;}
        .blink{animation:blink 2.5s infinite;}
        .tap{transition:transform .12s,opacity .12s;cursor:pointer;}
        .tap:active{transform:scale(0.96);opacity:0.8;}
      `}</style>

      {/* STICKY HEADER */}
      <div style={{position:"sticky",top:0,zIndex:40,background:"#07090fee",backdropFilter:"blur(24px)",padding:"48px 18px 0",borderBottom:"1px solid #0f1623"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
          <div>
            <div style={{fontSize:10,letterSpacing:"0.18em",color:"#334155",textTransform:"uppercase",fontWeight:600}}>CashFlow</div>
            <div style={{fontSize:24,fontWeight:800,letterSpacing:"-0.04em",lineHeight:1.1}}>Intelligence</div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:6,background:health.bg,border:`1px solid ${health.color}33`,borderRadius:20,padding:"6px 12px"}}>
            <div className="blink" style={{width:6,height:6,borderRadius:"50%",background:health.color}}/>
            <span style={{fontSize:12,fontWeight:700,color:health.color}}>{health.label}</span>
          </div>
        </div>
        <div style={{display:"flex",gap:0,borderBottom:"1px solid #0f1623"}}>
          {[["dashboard","Overview"],["forecast","Forecast"],["income","Income"],["bills","Bills"]].map(([id,label])=>(
            <button key={id} onClick={()=>setActiveTab(id)} className="tap"
              style={{flex:1,padding:"10px 4px",background:"transparent",border:"none",fontSize:12,fontWeight:700,
                color:activeTab===id?"#f1f5f9":"#334155",
                borderBottom:`2px solid ${activeTab===id?"#10b981":"transparent"}`,
                transition:"color .2s,border-color .2s"}}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div style={{padding:"16px 16px 0"}}>

        {/* BALANCE SETUP GATE */}
        {balance===null&&(
          <div className="fu" style={{background:"#0d1420",borderRadius:20,padding:24,border:"1px solid #1e293b",marginBottom:12}}>
            <div style={{fontSize:13,color:"#64748b",marginBottom:16,lineHeight:1.6}}>
              <span style={{fontSize:22,display:"block",marginBottom:8}}>👋</span>
              <strong style={{color:"#f1f5f9"}}>Welcome.</strong> This app uses only real data you enter. Nothing is assumed.<br/><br/>
              Start by entering your current bank balance.
            </div>
            <div style={{display:"flex",gap:8}}>
              <div style={{position:"relative",flex:1}}>
                <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"#64748b"}}>£</span>
                <input type="number" value={balanceInput} onChange={e=>setBalanceInput(e.target.value)}
                  placeholder="Current balance" onKeyDown={e=>e.key==="Enter"&&handleSetBalance()}
                  style={{...inputStyle,paddingLeft:26}} autoFocus/>
              </div>
              <button onClick={handleSetBalance} className="tap"
                style={{padding:"10px 18px",borderRadius:10,border:"none",background:"#10b981",color:"#fff",fontSize:14,fontWeight:700}}>
                Set
              </button>
            </div>
          </div>
        )}

        {/* TABS */}
        {activeTab==="dashboard"&&balance!==null&&(
          <DashboardTab {...{balance,editingBal,setEditingBal,newBal,setNewBal,handleUpdateBalance,health,spark,safeFor,totalMonthly,forecast,riskDates,minWeeklyIncome,nextBillsDash,simAmount,setSimAmount,simResult,incomeHistory,groceryHistory,energyHistory,setModal}}/>
        )}
        {activeTab==="forecast"&&(
          <ForecastTab forecast={forecast} balance={balance}/>
        )}
        {activeTab==="income"&&(
          <IncomeTab {...{incomeHistory,forecast,groceryHistory,energyHistory,setModal,handleEditIncome,handleDeleteIncome}}/>
        )}
        {activeTab==="bills"&&(
          <BillsTab {...{billsSorted,paidHistory,forecast,setModal,totalMonthly,expenses}}/>
        )}
      </div>

      {/* FABs */}
      {activeTab==="income"&&(
        <button onClick={()=>setModal({type:"income"})} className="tap"
          style={{position:"fixed",bottom:28,right:18,width:56,height:56,borderRadius:"50%",background:"#10b981",border:"none",color:"#fff",fontSize:24,boxShadow:"0 4px 24px #10b98155",zIndex:30}}>
          +
        </button>
      )}
      {activeTab==="bills"&&(
        <button onClick={()=>setModal({type:"expense",data:null})} className="tap"
          style={{position:"fixed",bottom:28,right:18,width:56,height:56,borderRadius:"50%",background:"#6366f1",border:"none",color:"#fff",fontSize:24,boxShadow:"0 4px 24px #6366f155",zIndex:30}}>
          +
        </button>
      )}

      {/* MODALS */}
      {modal?.type==="income"&&<AddIncomeModal onSave={handleAddIncome} onClose={()=>setModal(null)}/>}
      {modal?.type==="editIncome"&&<EditIncomeModal entry={modal.entry} onSave={handleEditIncome} onDelete={handleDeleteIncome} onClose={()=>setModal(null)}/>}
      {modal?.type==="variable"&&<AddVariableModal varType={modal.varType}
        onSave={entry=>{
          if(modal.varType==="energy") setEnergyHistory(h=>[...h,entry]);
          else setGroceryHistory(h=>[...h,entry]);
        }}
        onClose={()=>setModal(null)}/>}
      {modal?.type==="expense"&&(
        <ExpenseModal expense={modal.data} onSave={handleSaveExpense}
          onDelete={handleDeleteExpense} onPaid={handlePaidExpense} onClose={()=>setModal(null)}/>
      )}
    </div>
  );
}

// ─── DASHBOARD TAB ─────────────────────────────────────────────────────────
function DashboardTab({ balance,editingBal,setEditingBal,newBal,setNewBal,handleUpdateBalance,health,spark,safeFor,totalMonthly,forecast,riskDates,minWeeklyIncome,nextBillsDash,simAmount,setSimAmount,simResult,incomeHistory,groceryHistory,energyHistory,setModal }) {
  const dataScore = [incomeHistory.length>=1,incomeHistory.length>=3,groceryHistory.length>=1,energyHistory.length>=1].filter(Boolean).length;

  return (
    <div style={{display:"flex",flexDirection:"column",gap:12}}>
      {/* Balance hero */}
      <div className="fu" style={{background:`linear-gradient(145deg,${health.bg},#0a0f1a)`,border:`1px solid ${health.color}20`,borderRadius:22,padding:"22px 20px 18px"}}>
        <div style={{fontSize:10,color:health.accent,letterSpacing:"0.14em",textTransform:"uppercase",fontWeight:600,marginBottom:4}}>Current Balance</div>

        {editingBal ? (
          <div style={{display:"flex",gap:8,marginBottom:14}}>
            <div style={{position:"relative",flex:1}}>
              <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"#64748b"}}>£</span>
              <input type="number" value={newBal} onChange={e=>setNewBal(e.target.value)}
                placeholder={balance.toFixed(2)} style={{...inputStyle,paddingLeft:26}} autoFocus/>
            </div>
            <button onClick={handleUpdateBalance} className="tap"
              style={{padding:"10px 14px",borderRadius:10,border:"none",background:"#10b981",color:"#fff",fontSize:13,fontWeight:700}}>Save</button>
            <button onClick={()=>{setEditingBal(false);setNewBal("");}} className="tap"
              style={{padding:"10px 12px",borderRadius:10,border:"1px solid #1e293b",background:"transparent",color:"#64748b",fontSize:15}}>×</button>
          </div>
        ):(
          <div style={{display:"flex",alignItems:"baseline",gap:10,marginBottom:14}} onClick={()=>setEditingBal(true)} className="tap">
            <div style={{fontSize:46,fontWeight:800,letterSpacing:"-0.05em",fontFamily:"'JetBrains Mono',monospace",color:"#fff"}}>
              {gbp(balance)}
            </div>
            <div style={{fontSize:11,color:"#334155",paddingBottom:4}}>tap to edit</div>
          </div>
        )}

        <div style={{display:"flex",gap:8,marginBottom:12}}>
          <div style={{flex:1,background:"#ffffff09",borderRadius:12,padding:"9px 12px"}}>
            <div style={{fontSize:9,color:"#475569",textTransform:"uppercase",letterSpacing:"0.1em"}}>Safe for</div>
            <div style={{fontSize:18,fontWeight:800,fontFamily:"'JetBrains Mono',monospace",color:health.color,marginTop:2}}>{safeFor===null?"—":`${safeFor}d`}</div>
          </div>
          <div style={{flex:1,background:"#ffffff09",borderRadius:12,padding:"9px 12px"}}>
            <div style={{fontSize:9,color:"#475569",textTransform:"uppercase",letterSpacing:"0.1em"}}>Monthly out</div>
            <div style={{fontSize:18,fontWeight:800,fontFamily:"'JetBrains Mono',monospace",color:"#f1f5f9",marginTop:2}}>{gbp(totalMonthly)}</div>
          </div>
        </div>

        <Sparkline data={spark} width={360} height={52}/>
        <div style={{display:"flex",justifyContent:"space-between",marginTop:4,fontSize:9,color:"#334155"}}>
          <span>Today</span><span>45 days</span>
        </div>
      </div>

      {/* Data build prompt */}
      {dataScore<4&&(
        <div className="fu" style={{background:"#0d1420",border:"1px solid #1e293b",borderRadius:16,padding:"16px"}}>
          <SectionTitle icon="📊" title="Build Your Forecast"/>
          <div style={{fontSize:11,color:"#64748b",margin:"6px 0 12px"}}>Add real data to unlock accurate predictions.</div>
          {[
            [incomeHistory.length>=1,"Log your first weekly income",()=>setModal({type:"income"})],
            [incomeHistory.length>=3,"3+ income entries for rolling average",null],
            [groceryHistory.length>=1,"Add a grocery shop",()=>setModal({type:"variable",varType:"grocery"})],
            [energyHistory.length>=1,"Add an Octopus Energy bill",()=>setModal({type:"variable",varType:"energy"})],
          ].map(([done,label,action],i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}>
              <div style={{width:18,height:18,borderRadius:"50%",background:done?"#10b98122":"#1e293b",border:`1px solid ${done?"#10b981":"#334155"}`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                {done&&<span style={{fontSize:10,color:"#10b981"}}>✓</span>}
              </div>
              <span style={{fontSize:12,color:done?"#475569":"#94a3b8",flex:1,textDecoration:done?"line-through":"none"}}>{label}</span>
              {!done&&action&&(
                <button onClick={action} className="tap"
                  style={{fontSize:11,color:"#10b981",background:"transparent",border:"1px solid #10b98133",borderRadius:8,padding:"4px 10px"}}>
                  Add →
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Risk warning */}
      {riskDates.length>0&&(
        <div className="fu" style={{background:"#1c0505",border:"1px solid #7f1d1d",borderRadius:16,padding:"14px 16px"}}>
          <div style={{fontSize:13,fontWeight:700,color:"#fca5a5",marginBottom:4}}>⚠ Balance Risk Detected</div>
          <div style={{fontSize:12,color:"#ef4444"}}>
            Projected negative balance on {fmt(riskDates[0].date)} (day {riskDates[0].day})
          </div>
        </div>
      )}

      {/* Income guidance */}
      <div className="fu" style={{background:"#0d1420",border:"1px solid #1e293b",borderRadius:16,padding:"16px"}}>
        <SectionTitle icon="🎯" title="Weekly Income Target"/>
        <div style={{marginTop:12}}>
          {minWeeklyIncome!==null?(
            <>
              <InfoRow label="Min needed (next 30d)" value={gbp(minWeeklyIncome)} valueColor={forecast?.avgIncome&&minWeeklyIncome>forecast.avgIncome?"#ef4444":"#10b981"}/>
              {forecast?.avgIncome&&<InfoRow label={`Rolling avg (${incomeHistory.length}wks)`} value={gbp(forecast.avgIncome)}/>}
              {forecast?.avgIncome&&(
                <div style={{fontSize:12,color:forecast.avgIncome>=minWeeklyIncome?"#10b981":"#ef4444",lineHeight:1.5,marginTop:4}}>
                  {forecast.avgIncome>=minWeeklyIncome
                    ?`✓ Average covers minimum by ${gbp(forecast.avgIncome-minWeeklyIncome)}`
                    :`⚡ Shortfall of ${gbp(minWeeklyIncome-forecast.avgIncome)}/wk vs your average`}
                </div>
              )}
            </>
          ):(
            <div style={{fontSize:12,color:"#475569"}}>Add income entries to unlock this guidance.</div>
          )}
        </div>
      </div>

      {/* Simulator */}
      <div className="fu" style={{background:"#0d1420",border:"1px solid #1e293b",borderRadius:16,padding:"16px"}}>
        <SectionTitle icon="🔮" title="Income Simulator"/>
        <div style={{fontSize:11,color:"#475569",margin:"4px 0 12px"}}>What if I earn this next week?</div>
        <div style={{position:"relative"}}>
          <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"#64748b"}}>£</span>
          <input type="number" value={simAmount} onChange={e=>setSimAmount(e.target.value)} placeholder="Enter amount"
            style={{...inputStyle,paddingLeft:26}}/>
        </div>
        {simResult&&(
          <div style={{marginTop:10,padding:"12px 14px",borderRadius:12,background:simResult.safe?"#051c12":"#1c0505",border:`1px solid ${simResult.safe?"#10b98133":"#ef444433"}`}}>
            <div style={{fontWeight:700,color:simResult.safe?"#6ee7b7":"#fca5a5",fontSize:13}}>
              {simResult.safe?"✓ You would stay financially safe":`⚠ Risk on day ${simResult.firstRisk?.day}`}
            </div>
            <div style={{fontSize:11,color:"#64748b",marginTop:4}}>
              {simResult.safe?"All projected bills covered for 3+ weeks":`Balance may go negative around ${simResult.firstRisk?fmt(simResult.firstRisk.date):"soon"}`}
            </div>
          </div>
        )}
      </div>

      {/* Next bills */}
      {nextBillsDash.length>0&&(
        <div className="fu" style={{background:"#0d1420",border:"1px solid #1e293b",borderRadius:16,padding:"16px"}}>
          <SectionTitle icon="📅" title="Next Bills Due"/>
          <div style={{marginTop:10,display:"flex",flexDirection:"column",gap:6}}>
            {nextBillsDash.map((b,i)=>(
              <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 12px",background:"#0a0f1a",borderRadius:11,border:b.daysAway<=3?"1px solid #ef444422":"1px solid #0f1623"}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <PriorityDot priority={b.priority}/>
                  <div>
                    <div style={{fontSize:13,fontWeight:600}}>{b.name}</div>
                    <div style={{fontSize:10,color:"#475569"}}>{fmt(b.due)} · {b.daysAway===0?"Today":`in ${b.daysAway}d`}</div>
                  </div>
                </div>
                <div style={{fontSize:14,fontWeight:700,fontFamily:"'JetBrains Mono',monospace",color:b.daysAway<=3?"#fca5a5":"#f1f5f9"}}>{gbp(b.amount)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── FORECAST TAB ──────────────────────────────────────────────────────────
function ForecastTab({ forecast, balance }) {
  const [zoom,setZoom]=useState(30);

  if (balance===null) return <EmptyState icon="📈" message="Set your balance first to see forecast projections."/>;
  if (!forecast?.hasIncome) return <EmptyState icon="📈" message="Add at least one income entry to generate a forecast. The system never assumes income."/>;

  const visible=forecast.timeline.slice(0,zoom);
  const minBal=Math.min(...visible.map(d=>d.balance));
  const maxBal=Math.max(...visible.map(d=>d.balance));

  return (
    <div style={{display:"flex",flexDirection:"column",gap:12}}>
      <div className="fu">
        <Card>
          <SectionTitle icon="📈" title="Balance Forecast"/>
          <div style={{display:"flex",gap:6,margin:"12px 0"}}>
            {[14,30,60,90].map(d=>(
              <button key={d} onClick={()=>setZoom(d)} className="tap"
                style={{flex:1,padding:"7px 4px",borderRadius:8,border:"none",fontSize:12,fontWeight:700,
                  background:zoom===d?"#1e293b":"transparent",color:zoom===d?"#f1f5f9":"#334155"}}>
                {d}d
              </button>
            ))}
          </div>
          <Sparkline data={visible} width={362} height={72}/>
          <div style={{display:"flex",justifyContent:"space-between",marginTop:6,fontSize:9,color:"#334155"}}>
            <span>Today</span><span>{zoom}d</span>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:12}}>
            <StatBox label="Projected Low"  value={gbp(minBal)} color={minBal<0?"#ef4444":"#f1f5f9"}/>
            <StatBox label="Projected High" value={gbp(maxBal)} color="#10b981"/>
          </div>
          {(!forecast.hasGrocery||!forecast.hasEnergy)&&(
            <div style={{marginTop:12,fontSize:11,color:"#475569",lineHeight:1.5,background:"#0a0f1a",borderRadius:10,padding:"10px 12px"}}>
              ℹ Forecast accuracy improves as you add grocery and energy data. Variable expenses excluded until logged.
            </div>
          )}
        </Card>
      </div>

      <div className="fu">
        <Card>
          <SectionTitle icon="🗓" title="Event Timeline"/>
          <div style={{marginTop:12}}>
            {visible.filter(d=>d.events.length>0).map((day,i)=>(
              <div key={i} style={{display:"flex",gap:12,paddingBottom:14,borderLeft:`2px solid ${day.balance<0?"#ef4444":day.balance<300?"#f59e0b22":"#1e293b"}`,paddingLeft:14,position:"relative"}}>
                <div style={{position:"absolute",left:-4.5,top:1,width:7,height:7,borderRadius:"50%",background:day.balance<0?"#ef4444":day.balance<300?"#f59e0b":"#10b981"}}/>
                <div style={{minWidth:56}}>
                  <div style={{fontSize:10,color:"#475569"}}>{fmt(day.date)}</div>
                  <div style={{fontSize:13,fontWeight:700,fontFamily:"'JetBrains Mono',monospace",color:day.balance<0?"#ef4444":"#f1f5f9",marginTop:1}}>{gbp(day.balance)}</div>
                </div>
                <div style={{flex:1}}>
                  {day.events.map((ev,j)=>(
                    <div key={j} style={{fontSize:11,color:ev.type==="income"?"#6ee7b7":ev.variable?"#818cf8":"#94a3b8",marginBottom:2}}>
                      {ev.type==="income"?"+":"−"}{gbp(Math.abs(ev.amount))} {ev.label}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ─── INCOME TAB ─────────────────────────────────────────────────────────────
function IncomeTab({ incomeHistory, forecast, groceryHistory, energyHistory, setModal }) {
  const amts = incomeHistory.map(e=>e.amount);
  const avgInc = avg(amts);
  const latest = amts[amts.length-1]||null;
  const trend  = amts.length>=2?latest-amts[amts.length-2]:null;

  return (
    <div style={{display:"flex",flexDirection:"column",gap:12,paddingBottom:80}}>
      {/* Summary */}
      <div className="fu">
        <Card>
          <SectionTitle icon="💷" title="Weekly Income"/>
          {incomeHistory.length===0?(
            <div style={{marginTop:12,fontSize:12,color:"#475569",lineHeight:1.6}}>
              No income logged yet. Tap + to add this week's income. Every entry is editable and deletable.
            </div>
          ):(
            <div style={{marginTop:12}}>
              {latest&&<InfoRow label="Latest entry" value={gbp(latest)} valueColor="#6ee7b7"/>}
              {avgInc&&<InfoRow label={`Rolling avg (${amts.length} entries)`} value={gbp(avgInc)}/>}
              {avgInc&&<InfoRow label="Est. monthly" value={gbp(avgInc*4.33)}/>}
              {trend!==null&&(
                <div style={{fontSize:11,color:trend>=0?"#10b981":"#ef4444",marginTop:4}}>
                  {trend>=0?`↑ Up ${gbp(trend)} vs previous`:`↓ Down ${gbp(Math.abs(trend))} vs previous`}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Income history — FULLY EDITABLE / DELETABLE */}
      {incomeHistory.length>0&&(
        <div className="fu">
          <Card>
            <SectionTitle icon="📋" title="Income History"/>
            <div style={{fontSize:11,color:"#334155",margin:"4px 0 12px"}}>Tap any entry to edit or delete it</div>
            {[...incomeHistory].sort((a,b)=>b.date.localeCompare(a.date)).map(entry=>(
              <button key={entry.id} onClick={()=>setModal({type:"editIncome",entry})} className="tap"
                style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 0",borderBottom:"1px solid #0f1623",background:"transparent",border:"none",width:"100%",borderBottom:"1px solid #0f1623",cursor:"pointer",textAlign:"left"}}>
                <span style={{fontSize:12,color:"#64748b"}}>{entry.date}</span>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <span style={{fontSize:13,fontWeight:600,fontFamily:"'JetBrains Mono',monospace",color:"#6ee7b7"}}>+{gbp(entry.amount)}</span>
                  <span style={{fontSize:11,color:"#334155"}}>›</span>
                </div>
              </button>
            ))}
          </Card>
        </div>
      )}

      {/* Groceries */}
      <div className="fu">
        <Card>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <SectionTitle icon="🛒" title="Groceries"/>
            <button onClick={()=>setModal({type:"variable",varType:"grocery"})} className="tap"
              style={{fontSize:12,color:"#fbbf24",background:"#fbbf2411",border:"1px solid #fbbf2422",borderRadius:8,padding:"5px 12px"}}>
              + Add
            </button>
          </div>
          {groceryHistory.length===0?(
            <div style={{marginTop:10,fontSize:12,color:"#475569"}}>No grocery entries yet. Each entry builds your weekly average.</div>
          ):(
            <>
              <div style={{marginTop:10}}>
                <InfoRow label={`Weekly avg (${groceryHistory.length} entries)`} value={gbp(avg(groceryHistory.map(e=>e.amount)))}/>
              </div>
              {[...groceryHistory].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5).map(e=>(
                <div key={e.id} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:"1px solid #0f1623"}}>
                  <span style={{fontSize:12,color:"#64748b"}}>{e.date}</span>
                  <span style={{fontSize:13,fontWeight:600,fontFamily:"'JetBrains Mono',monospace",color:"#fcd34d"}}>{gbp(e.amount)}</span>
                </div>
              ))}
            </>
          )}
        </Card>
      </div>

      {/* Energy */}
      <div className="fu">
        <Card>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <SectionTitle icon="⚡" title="Octopus Energy"/>
            <button onClick={()=>setModal({type:"variable",varType:"energy"})} className="tap"
              style={{fontSize:12,color:"#a78bfa",background:"#a78bfa11",border:"1px solid #a78bfa22",borderRadius:8,padding:"5px 12px"}}>
              + Add
            </button>
          </div>
          {energyHistory.length===0?(
            <div style={{marginTop:10,fontSize:12,color:"#475569"}}>No energy bills logged yet. Add each bill as you receive it on the 8th.</div>
          ):(
            <>
              <div style={{marginTop:10}}>
                <InfoRow label={`Monthly avg (${energyHistory.length} bills)`} value={gbp(avg(energyHistory.map(e=>e.amount)))}/>
              </div>
              {[...energyHistory].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4).map((e,i,arr)=>{
                const prev=arr[i+1];
                const chg=prev?((e.amount-prev.amount)/prev.amount*100).toFixed(0):null;
                return (
                  <div key={e.id} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:"1px solid #0f1623"}}>
                    <span style={{fontSize:12,color:"#64748b"}}>
                      {e.date}
                      {chg&&<span style={{color:parseFloat(chg)>0?"#ef4444":"#10b981",marginLeft:6}}>{parseFloat(chg)>0?"↑":"↓"}{Math.abs(chg)}%</span>}
                    </span>
                    <span style={{fontSize:13,fontWeight:600,fontFamily:"'JetBrains Mono',monospace",color:"#a5b4fc"}}>{gbp(e.amount)}</span>
                  </div>
                );
              })}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

// ─── BILLS TAB ──────────────────────────────────────────────────────────────
function BillsTab({ billsSorted, paidHistory, forecast, setModal, totalMonthly, expenses }) {
  const [showHistory, setShowHistory] = useState(false);
  const todayStr = isoDate();
  const critTotal = expenses.filter(e=>e.priority==="critical").reduce((s,e)=>s+e.amount,0);

  // Split active bills into "due soon" (≤7d) vs "upcoming" (>7d)
  const activeBills = billsSorted.map(exp=>{
    const due = exp.nextDueISO ? new Date(exp.nextDueISO+"T12:00:00") : nextDue(exp.day);
    const days = Math.round((due-todayD())/86400000);
    return {...exp, due, daysAway:days};
  });
  const dueSoon  = activeBills.filter(b=>b.daysAway<=7);
  const upcoming = activeBills.filter(b=>b.daysAway>7);

  // Paid history sorted latest first
  const paidSorted = [...paidHistory].sort((a,b)=>b.paidOn.localeCompare(a.paidOn));

  function BillRow({ b }) {
    const pcfg = PRIORITY_CONFIG[b.priority];
    const isDue = b.daysAway===0;
    const isUrgent = b.daysAway<=3;
    return (
      <button onClick={()=>setModal({type:"expense",data:b})} className="tap"
        style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"11px 12px",
          background:isDue?"#1c0a05":"#0a0f1a",
          borderRadius:12,border:`1px solid ${isDue?"#92400e33":isUrgent?"#ef444422":"#1e293b"}`,
          cursor:"pointer",textAlign:"left",width:"100%"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <PriorityDot priority={b.priority}/>
          <div>
            <div style={{fontSize:13,fontWeight:600,color:"#f1f5f9"}}>{b.name}</div>
            <div style={{fontSize:10,color:"#475569",marginTop:1}}>
              {fmt(b.due)} · {isDue?"Due today":b.daysAway===1?"Tomorrow":`in ${b.daysAway}d`} · {b.category}
            </div>
          </div>
        </div>
        <div style={{textAlign:"right"}}>
          <div style={{fontSize:14,fontWeight:700,fontFamily:"'JetBrains Mono',monospace",color:isDue?"#fca5a5":isUrgent?"#fcd34d":"#f1f5f9"}}>{gbp(b.amount)}</div>
          <StatusChip text={isDue?"DUE TODAY":isUrgent?"SOON":"UPCOMING"} color={isDue?"#ef4444":isUrgent?"#f59e0b":"#475569"}/>
        </div>
      </button>
    );
  }

  return (
    <div style={{display:"flex",flexDirection:"column",gap:12,paddingBottom:80}}>
      {/* Summary */}
      <div className="fu">
        <Card>
          <SectionTitle icon="📊" title="Monthly Summary"/>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:12}}>
            <StatBox label="Fixed Bills"   value={gbp(expenses.reduce((s,e)=>s+e.amount,0))}/>
            <StatBox label="Critical"      value={gbp(critTotal)} color="#f87171"/>
            <StatBox label="+ Variables"   value={forecast?.avgEnergy?`~${gbp((forecast.avgEnergy||0)+(forecast.avgGrocery||0)*4.33)}`:"—"} color="#818cf8"/>
            <StatBox label="Weekly equiv." value={gbp(totalMonthly/4.33)}/>
          </div>
        </Card>
      </div>

      {/* NEXT BILLS — due within 7 days */}
      <div className="fu">
        <Card>
          <SectionTitle icon="🔴" title="Next Bills"/>
          <div style={{fontSize:11,color:"#334155",margin:"4px 0 10px"}}>Due within 7 days · sorted by date · tap to edit or mark paid</div>
          {dueSoon.length===0?(
            <div style={{fontSize:12,color:"#334155",padding:"12px 0"}}>No bills due in the next 7 days.</div>
          ):(
            <div style={{display:"flex",flexDirection:"column",gap:6}}>
              {dueSoon.map(b=><BillRow key={b.id} b={b}/>)}
            </div>
          )}
        </Card>
      </div>

      {/* UPCOMING BILLS */}
      <div className="fu">
        <Card>
          <SectionTitle icon="📆" title="Upcoming"/>
          <div style={{fontSize:11,color:"#334155",margin:"4px 0 10px"}}>All future bills · sorted by due date ascending</div>
          {upcoming.length===0?(
            <div style={{fontSize:12,color:"#334155",padding:"12px 0"}}>No upcoming bills beyond 7 days.</div>
          ):(
            <div style={{display:"flex",flexDirection:"column",gap:6}}>
              {upcoming.map(b=><BillRow key={b.id} b={b}/>)}
            </div>
          )}
        </Card>
      </div>

      {/* Variable expenses */}
      <div className="fu">
        <Card>
          <SectionTitle icon="〰️" title="Variable Expenses"/>
          <div style={{marginTop:10,display:"flex",flexDirection:"column",gap:6}}>
            {[
              {icon:"⚡",name:"Octopus Energy",sub:"8th · monthly",value:forecast?.avgEnergy?`~${gbp(forecast.avgEnergy)}/mo`:"No data yet",color:"#818cf8"},
              {icon:"🛒",name:"Groceries",sub:"weekly",value:forecast?.avgGrocery?`~${gbp(forecast.avgGrocery)}/wk`:"No data yet",color:"#fbbf24"},
            ].map(r=>(
              <div key={r.name} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 12px",background:"#0a0f1a",borderRadius:12,border:"1px solid #1e293b"}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <span style={{fontSize:16}}>{r.icon}</span>
                  <div>
                    <div style={{fontSize:13,fontWeight:600,color:"#f1f5f9"}}>{r.name}</div>
                    <div style={{fontSize:10,color:"#475569"}}>{r.sub}</div>
                  </div>
                </div>
                <div style={{fontSize:13,fontWeight:600,fontFamily:"'JetBrains Mono',monospace",color:r.value.includes("No")?"#334155":r.color}}>{r.value}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* PAID HISTORY */}
      <div className="fu">
        <Card>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <SectionTitle icon="✅" title="Payment History"/>
            {paidHistory.length>0&&(
              <button onClick={()=>setShowHistory(h=>!h)} className="tap"
                style={{fontSize:11,color:"#475569",background:"transparent",border:"1px solid #1e293b",borderRadius:8,padding:"4px 10px"}}>
                {showHistory?"Hide":"Show"}
              </button>
            )}
          </div>
          {paidHistory.length===0?(
            <div style={{marginTop:10,fontSize:12,color:"#334155"}}>No payments recorded yet. Mark a bill as paid to see it here.</div>
          ):showHistory?(
            <div style={{marginTop:10,display:"flex",flexDirection:"column",gap:0}}>
              {paidSorted.map((p,i)=>(
                <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"9px 0",borderBottom:"1px solid #0f1623",opacity:0.7}}>
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <div style={{width:7,height:7,borderRadius:"50%",background:"#10b981",flexShrink:0}}/>
                    <div>
                      <div style={{fontSize:13,fontWeight:500,color:"#94a3b8"}}>{p.name}</div>
                      <div style={{fontSize:10,color:"#334155"}}>Paid {p.paidOn} · cycle {p.paidCycle}</div>
                    </div>
                  </div>
                  <div style={{fontSize:13,fontWeight:700,fontFamily:"'JetBrains Mono',monospace",color:"#475569",textDecoration:"line-through"}}>{gbp(p.amount)}</div>
                </div>
              ))}
            </div>
          ):(
            <div style={{marginTop:10,fontSize:12,color:"#475569"}}>{paidHistory.length} payment{paidHistory.length!==1?"s":""} recorded. Tap Show to view.</div>
          )}
        </Card>
      </div>
    </div>
  );
}
