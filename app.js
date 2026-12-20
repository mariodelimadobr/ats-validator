let profiles = {};

const profileSelect = document.getElementById("profileSelect");
const cvInput = document.getElementById("cvInput");
const enableJobMatch = document.getElementById("enableJobMatch");
const jobInput = document.getElementById("jobInput");
const analyzeBtn = document.getElementById("analyzeBtn");
const clearBtn = document.getElementById("clearBtn");
const resultSection = document.getElementById("resultSection");

const STOPWORDS = new Set([
 // PT
 "para", "como", "mais", "sobre", "entre", "pelo", "pela", "pelos", "pelas", "como", "está", "estao", "isso", "esse", "essa", "voce", "você", "nosso", "nossa", "seus", "suas", "com", "sem", "por", "uma", "umas", "uns", "que", "dos", "das", "nas", "nos", "ser", "ter", "foi", "sao", "são",
 // IT
 "per", "con", "una", "uno", "del", "della", "dello", "degli", "delle", "nel", "nella", "nello", "negli", "nelle", "sul", "sulla", "come", "che", "chi", "piu", "più", "sono", "siamo", "essere", "avere", "nostro", "nostra", "tuo", "tua", "lavoro", "ruolo", "azienda", "cerchiamo", "candidato",
 // EN
 "the", "and", "for", "with", "that", "this", "from", "your", "have", "will", "are", "was", "were", "has", "not", "but", "you", "our", "all", "can", "into", "about", "more", "than", "role", "job", "team", "company", "work", "experience", "years"
]);

async function loadProfiles() {
 try {
  const response = await fetch("./rules/profiles.json");
  profiles = await response.json();

  profileSelect.innerHTML = "";
  Object.entries(profiles).forEach(([code, data]) => {
   const opt = document.createElement("option");
   opt.value = code;
   opt.textContent = data.label;
   profileSelect.appendChild(opt);
  });
 } catch (err) {
  profileSelect.innerHTML = `<option value="">Erro ao carregar profiles.json</option>`;
  console.error("Erro ao carregar perfis:", err);
 }
}

function stripHtml(raw) {
 const parser = new DOMParser();
 const doc = parser.parseFromString(raw, "text/html");
 doc.querySelectorAll("script, style, noscript").forEach((el) => el.remove());
 return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

function countWords(text) {
 if (!text) return 0;
 return text.split(/\s+/).filter(Boolean).length;
}

function extractJobKeywords(jobText, limit = 20) {
 const cleaned = jobText
  .toLowerCase()
  .replace(/[^\p{L}\p{N}+#.\s-]/gu, " ");

 const freq = {};
 cleaned.split(/\s+/).forEach((rawToken) => {
  const token = rawToken.replace(/^[.-]+|[.-]+$/g, "");
  if (token.length < 3 || STOPWORDS.has(token) || /^\d+$/.test(token)) return;
  freq[token] = (freq[token] || 0) + 1;
 });

 return Object.entries(freq)
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .slice(0, limit)
  .map(([word]) => word);
}

function computeJobMatch(cvLowerText, rawJobText) {
 const keywords = extractJobKeywords(rawJobText, 20);
 if (keywords.length === 0) return null;

 const matched = [];
 const missing = [];

 keywords.forEach((kw) => {
  if (cvLowerText.includes(kw)) matched.push(kw);
  else missing.push(kw);
 });

 const percentage = Math.round((matched.length / keywords.length) * 100);
 return {
  percentage,
  total_keywords: keywords.length,
  matched,
  missing
 };
}

function analyzeCV() {
 const rawContent = cvInput.value.trim();
 const profileCode = profileSelect.value;
 const profile = profiles[profileCode];

 if (!rawContent || !profile) {
  alert("Cole o conteúdo do currículo e selecione um perfil válido.");
  return;
 }

 const isHtml = /<\/?[a-z][\s\S]*>/i.test(rawContent);
 const cleanText = isHtml ? stripHtml(rawContent) : rawContent.replace(/\s+/g, " ").trim();
 const lowerText = cleanText.toLowerCase();
 const words = countWords(cleanText);

 let score = 0;
 const recommendations = [];

 // 1. Contatos (30 pontos)
 const contacts = {
  email: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(cleanText),
  phone: /(\+?\d{1,3}[\s.-]?)?(\(?\d{2,4}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{3,5}/.test(cleanText),
  links: /(linkedin\.com|github\.com|https?:\/\/)/i.test(cleanText)
 };

 if (contacts.email) score += 12;
 else recommendations.push("Adicione um endereço de e-mail profissional visível.");

 if (contacts.phone) score += 10;
 else recommendations.push("Adicione um número de telefone com DDI/DDD (ex: +39 ...).");

 if (contacts.links) {
  score += 8;
  if (!/https:\/\//i.test(cleanText)) {
   recommendations.push("Certifique-se de que seus links contenham o prefixo \"https://\" para garantir que sejam clicáveis em qualquer ATS ou PDF.");
  }
 } else {
  recommendations.push("Inclua link para LinkedIn, GitHub ou portfólio contendo o prefixo \"https://\" (ex: https://github.com/seu-usuario).");
 }

 // 2. Seções estruturais (40 pontos)
 const sectionsResult = {};
 const sectionKeys = Object.keys(profile.sections);
 const pointsPerSection = 40 / sectionKeys.length;

 sectionKeys.forEach((sec) => {
  const found = profile.sections[sec].some((term) => lowerText.includes(term.toLowerCase()));
  sectionsResult[sec] = found;
  if (found) {
   score += pointsPerSection;
  } else {
   recommendations.push(`Seção não detectada para o padrão "${profile.label}": ${sec}.`);
  }
 });

 // 3. Tamanho do texto (15 pontos)
 const { min, max } = profile.ideal_words;
 if (words >= min && words <= max) {
  score += 15;
 } else if (words < min) {
  score += 5;
  recommendations.push(`Texto curto (${words} palavras). Tente detalhar mais resultados e ferramentas (ideal: ${min}–${max} palavras).`);
 } else {
  score += 10;
  recommendations.push(`Texto longo (${words} palavras). Avalie enxugar para facilitar a leitura rápida (ideal: ${min}–${max} palavras).`);
 }

 // 4. Diferenciais do perfil/país (15 pontos)
 const bonusResult = profile.bonus_keywords.map((item) => {
  const found = item.terms.some((t) => lowerText.includes(t.toLowerCase()));
  return { key: item.key, label: item.label, found };
 });

 const bonusPerItem = bonusResult.length > 0 ? 15 / bonusResult.length : 15;
 bonusResult.forEach((b) => {
  if (b.found) score += bonusPerItem;
  else recommendations.push(`Diferencial recomendado ausente: ${b.label}.`);
 });

 // 5. Comparação opcional com a vaga
 let jobMatch = null;
 if (enableJobMatch.checked) {
  const rawJobText = jobInput.value.trim();
  if (rawJobText) {
   jobMatch = computeJobMatch(lowerText, rawJobText);
   if (jobMatch && jobMatch.missing.length > 0) {
    recommendations.push(`Vaga: ${jobMatch.missing.length} palavra(s)-chave da descrição não foram encontradas no currículo.`);
   }
  } else {
   recommendations.push("Comparação com a vaga está ativada, mas o campo de descrição da vaga está vazio.");
  }
 }

 score = Math.min(100, Math.round(score));

 const report = {
  meta: {
   profile: profileCode,
   detected_format: isHtml ? "HTML" : "TEXT",
   word_count: words,
   job_match_enabled: enableJobMatch.checked,
   analyzed_at: new Date().toISOString()
  },
  score,
  contacts,
  sections: sectionsResult,
  bonus: bonusResult,
  job_match: jobMatch,
  recommendations
 };

 renderReport(report);
}

function renderReport(report) {
 document.getElementById("scoreValue").textContent = report.score;
 document.getElementById("summaryText").textContent =
  `Formato detectado: ${report.meta.detected_format} | Palavras: ${report.meta.word_count}`;

 const contactsList = document.getElementById("contactsList");
 contactsList.innerHTML = Object.entries(report.contacts)
  .map(([k, ok]) => `<li>${k.toUpperCase()}: <span class="${ok ? "ok" : "missing"}">${ok ? "OK" : "Ausente"}</span></li>`)
  .join("");

 const sectionsList = document.getElementById("sectionsList");
 sectionsList.innerHTML = Object.entries(report.sections)
  .map(([k, ok]) => `<li>${k.toUpperCase()}: <span class="${ok ? "ok" : "missing"}">${ok ? "Detectada" : "Não encontrada"}</span></li>`)
  .join("");

 const bonusList = document.getElementById("bonusList");
 bonusList.innerHTML = report.bonus
  .map((b) => `<li>${b.label}: <span class="${b.found ? "ok" : "missing"}">${b.found ? "Presente" : "Ausente"}</span></li>`)
  .join("");

 const jobMatchBlock = document.getElementById("jobMatchBlock");
 if (report.job_match) {
  document.getElementById("jobMatchScore").textContent = `${report.job_match.percentage}%`;
  document.getElementById("matchedKeywordsList").innerHTML = report.job_match.matched.length
   ? report.job_match.matched.map((kw) => `<li><span class="ok">✓</span> ${kw}</li>`).join("")
   : `<li>Nenhuma correspondência.</li>`;
  document.getElementById("missingKeywordsList").innerHTML = report.job_match.missing.length
   ? report.job_match.missing.map((kw) => `<li><span class="missing">✗</span> ${kw}</li>`).join("")
   : `<li><span class="ok">Todas as palavras-chave encontradas!</span></li>`;
  jobMatchBlock.classList.remove("hidden");
 } else {
  jobMatchBlock.classList.add("hidden");
 }

 const recList = document.getElementById("recommendationsList");
 recList.innerHTML = report.recommendations.length
  ? report.recommendations.map((r) => `<li>• ${r}</li>`).join("")
  : `<li><span class="ok">Nenhuma pendência estrutural encontrada!</span></li>`;

 document.getElementById("jsonOutput").textContent = JSON.stringify(report, null, 2);
 resultSection.classList.remove("hidden");
}

enableJobMatch.addEventListener("change", () => {
 jobInput.disabled = !enableJobMatch.checked;
 if (enableJobMatch.checked) jobInput.focus();
});

analyzeBtn.addEventListener("click", analyzeCV);
clearBtn.addEventListener("click", () => {
 cvInput.value = "";
 jobInput.value = "";
 enableJobMatch.checked = false;
 jobInput.disabled = true;
 resultSection.classList.add("hidden");
});

loadProfiles();
