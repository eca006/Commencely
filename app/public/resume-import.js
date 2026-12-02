import {validateResumeFile} from './resume-model.js';
export async function readResumeText(file){
  const type=validateResumeFile(file);
  if(type==='txt')return file.text();
  if(type==='docx'){
    if(!window.mammoth)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/vendor/mammoth.js';script.onload=resolve;script.onerror=()=>reject(new Error('Word reader could not load.'));document.head.append(script);});
    return (await window.mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()})).value;
  }
  const pdfjs=await import('/vendor/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.mjs';
  const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});task.onPassword=()=>task.destroy();
  try{const pdf=await task.promise;if(pdf.numPages>20)throw new Error('Choose a resume up to 20 pages.');const pages=[];for(let page=1;page<=pdf.numPages;page++){const content=await (await pdf.getPage(page)).getTextContent();pages.push(content.items.map(item=>item.str+(item.hasEOL?'\n':' ')).join(''));}return pages.join('\n\n');}finally{await task.destroy().catch(()=>{});}
}

const bulletLine = /^[•●▪‣*–-]\s+/;
const dateLine = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Spring|Summer|Fall|Winter|Expected|Graduated|Present|Current|20\d{2})\b/i;
const degreeLine = /^(?:Master|Bachelor|Associate|Doctor|MBA|MABA|B\.?S\.?|B\.?A\.?|M\.?S\.?|M\.?A\.?|High School|Certificate)\b/i;

function headingKey(line) {
  const heading = line.trim().toLowerCase().replace(/:$/, '');
  if (/^(?:professional )?(?:summary|profile|objective)$/.test(heading)) return 'summary';
  if (/^(?:(?:technical|analytical|technical and analytical|core|professional) )?skills$/.test(heading)) return 'skills';
  if (/^(?:education|education and training)$/.test(heading)) return 'education';
  if (/^(?:(?:work|professional|volunteer) )?experience$|^employment history$/.test(heading)) return 'experience';
  if (/^(?:(?:selected|ai|business|analysis|and|technology|academic|personal) )*projects$/.test(heading)) return 'projects';
  return null;
}

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const fullMonths = value => value.replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?(?=\s+\d{4})/gi,
  month => monthNames.find(name => name.toLowerCase().startsWith(month.replace('.', '').toLowerCase().slice(0, 3))));

// "Title | May 2025 - Aug 2025" → { text: 'Title', dates: 'May 2025 - August 2025' }
function splitDates(line) {
  const parts = line.split(/\s+\|\s+/);
  const last = parts.at(-1);
  if (parts.length > 1 && last.length < 60 && dateLine.test(last)) return { text: parts.slice(0, -1).join(' | '), dates: fullMonths(last) };
  return { text: line, dates: '' };
}

// "Brightline Logistics, Springfield, MO" → organization + location
function splitLocation(text) {
  const match = text.match(/^(.+?),\s*([\p{L} .'-]+,\s*[A-Z]{2})$/u);
  return match ? { name: match[1], location: match[2] } : { name: text, location: '' };
}

function importEntries(lines, kind) {
  const entries = [];
  let current;
  let inBullets = false;
  // Word files arrive without bullet characters, so plain task lines also count as an entry's body.
  let inBody = false;
  const textField = kind === 'experience' ? 'tasks' : kind === 'projects' ? 'contribution' : 'notes';
  const titleField = kind === 'experience' ? 'role' : kind === 'projects' ? 'title' : 'qualification';
  function start(title = '') {
    current = { [titleField]: title, [textField]: '' };
    entries.push(current);
    inBullets = false;
    inBody = false;
  }
  function setTitle(line) {
    const { text, dates } = splitDates(line);
    current[titleField] = text;
    if (dates && !current.dates) current.dates = dates;
  }
  function setOrganization(line) {
    const { text, dates } = splitDates(line);
    const { name, location } = splitLocation(text);
    current.organization = name;
    if (location && !current.location) current.location = location;
    if (dates && !current.dates) current.dates = dates;
  }
  function append(value, continuation = false) {
    current[textField] += (current[textField] ? continuation ? ' ' : '\n' : '') + value;
  }
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (!current) start();
    if (bulletLine.test(line)) {
      const value = line.replace(bulletLine, '');
      if (kind === 'experience' && dateLine.test(value) && value.length < 150 && !/[.!?]$/.test(value)) {
        if (current[titleField] || current[textField]) start(value);
        else current[titleField] = value;
        inBullets = false;
        continue;
      }
      if (kind === 'experience' && current.role && !current.organization && !inBullets &&
          value.length < 100 && !/[.!?]$/.test(value)) {
        setOrganization(value);
        continue;
      }
      append(value);
      inBullets = true;
      continue;
    }
    const shortLine = line.length < 150 && !/[.!?]$/.test(line);
    const titleShape = /\|/.test(line) || /^[A-Z][^a-z]*$/.test(line) ||
      /^(?:[A-Z][\w’'-]*)(?: (?:[A-Z][\w’'-]*|and|of|in|for|the|&|–|-)){1,9}$/.test(line);
    const looksLikeTitle = shortLine && (titleShape || dateLine.test(line));
    if (kind === 'education' && degreeLine.test(line)) {
      if (current[titleField] || current[textField]) start();
      setTitle(line);
      inBullets = false;
    } else if (kind === 'education' && !inBullets && dateLine.test(line)) {
      current.dates = [current.dates, line].filter(Boolean).join(' · ');
    } else if (kind === 'education' && !inBullets && /university|college|school|institute/i.test(line)) {
      const { name, location } = splitLocation(line);
      current.school = [current.school, name].filter(Boolean).join(' · ');
      if (location && !current.location) current.location = location;
    } else if (kind !== 'education' && looksLikeTitle) {
      if (inBullets || (inBody && titleShape)) {
        start();
        setTitle(line);
      } else if (!current[titleField] && !inBody) {
        setTitle(line);
        inBullets = false;
      } else if (kind === 'experience' && !current.organization && !inBody) {
        setOrganization(line);
      } else {
        append(line);
        inBody = true;
      }
    } else {
      append(line, inBullets);
      if (!inBullets) inBody = true;
    }
  }
  return entries.filter(entry => Object.values(entry).some(Boolean));
}

export function extractResumeHeader(text = '') {
  const header = {};
  const lines = text.split(/\r?\n/).map(line => line.replace(bulletLine, '').trim()).filter(Boolean);
  const first = lines[0] ?? '';
  const hasContact = lines.slice(0, 6).some(line => /@|\b(?:linkedin\.com|github\.io)\b|\d[\d ().+-]{7,}\d/i.test(line));
  if (hasContact && /^[\p{L} .’'-]{3,80}$/u.test(first) && first.split(/\s+/).length <= 6) {
    const parts = first.split(/\s+/);
    header.firstName = parts.shift();
    header.lastName = parts.join(' ');
    lines.shift();
  }
  const remaining = [];
  const links = [];
  for (const line of lines) {
    let rest = line;
    rest = rest.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, value => {
      if (header.email) return value;
      header.email = value; return '';
    });
    rest = rest.replace(/(?:\+?\(?\d[\d ().-]{7,}\d)/g, value => {
      if (header.phone) return value;
      header.phone = value.trim(); return '';
    });
    rest = rest.replace(/(?:https?:\/\/|www\.|linkedin\.com\/|[\w-]+\.github\.io\/)[^\s|]+/gi, value => {
      links.push(value); return '';
    });
    rest = rest.replace(/^[\s|,]+|[\s|,]+$/g, '').trim();
    const location = rest.match(/^([\p{L} .'-]+),\s*([\p{L} ]+?)(?:\s+(\d{5}(?:-\d{4})?))?$/u);
    if (location && !header.city && header.firstName) {
      header.city = location[1]; header.state = location[2]; header.zip = location[3] ?? '';
    } else if (rest) remaining.push(rest);
  }
  if (links.length) header.link = links.join(' | ');
  return { header, remaining: remaining.join('\n') };
}

export function parseResumeText(text = '') {
  const result = { importedText: '', summary: '', skills: '', education: [], experience: [], projects: [] };
  const blocks = {};
  let key = 'importedText';
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const heading = headingKey(line);
    if (heading) key = heading;
    else (blocks[key] ??= []).push(line);
  }
  for (const [field, lines] of Object.entries(blocks)) {
    if (['education', 'experience', 'projects'].includes(field)) result[field] = importEntries(lines, field);
    else if (field === 'summary') result[field] = lines.map(line => line.trim()).filter(Boolean).join(' ');
    else if (field === 'skills') {
      const skills = [];
      // With bullets, unbulleted lines are wrapped text; without any (Word), each line is its own skill line.
      const bulleted = lines.some(raw => bulletLine.test(raw.trim()));
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (bulletLine.test(line) || !skills.length || (!bulleted && !/^[a-z]/.test(line))) skills.push(line.replace(bulletLine, ''));
        else skills[skills.length - 1] += ' ' + line;
      }
      result[field] = skills.join('\n');
    } else result[field] = lines.join('\n').trim();
  }
  const { header, remaining } = extractResumeHeader(result.importedText);
  result.header = header;
  result.importedText = remaining;
  return result;
}
