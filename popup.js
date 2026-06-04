// ─────────────────────────────────────────────────────────────────────────────
// CareerDog – popup.js
// ─────────────────────────────────────────────────────────────────────────────

const FIELDS = ['firstName', 'lastName', 'email', 'phone', 'linkedin', 'location', 'zipCode', 'address', 'scriptUrl'];

// ── Job source detection ──────────────────────────────────────────────────────

/**
 * Returns { files, label } for supported job pages, or null for others.
 * `files` is injected via scripting.executeScript in order:
 *   shared/utils.js first (sets up CareerDog.*), then the site extractor.
 */
function getJobSource(url) {
  if (url?.includes('linkedin.com/jobs'))  return { files: ['shared/utils.js', 'sites/linkedin.js'],    label: 'LinkedIn',    platform: 'LinkedIn.com'    };
  if (url?.includes('greenhouse.io'))       return { files: ['shared/utils.js', 'sites/greenhouse.js'],  label: 'Greenhouse',  platform: 'Greenhouse.io'   };
  if (url?.includes('indeed.com'))          return { files: ['shared/utils.js', 'sites/indeed.js'],      label: 'Indeed',      platform: 'Indeed.com'      };
  if (url?.includes('glassdoor.com'))       return { files: ['shared/utils.js', 'sites/glassdoor.js'],   label: 'Glassdoor',   platform: 'Glassdoor.com'   };
  if (url?.includes('freelancer.com'))      return { files: ['shared/utils.js', 'sites/freelancer.js'],  label: 'Freelancer',  platform: 'Freelancer.com'  };
  return null;
}

// ── Utility ───────────────────────────────────────────────────────────────────

/** Show a brief status message, then fade it out. */
function setStatus(elId, msg, isError = false) {
  const el = document.getElementById(elId);
  el.textContent = msg;
  el.className = 'status' + (isError ? ' error' : '');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.textContent = ''; el.className = 'status'; }, 2500);
}

// ── Page navigation ───────────────────────────────────────────────────────────

const backBtn = document.getElementById('backBtn');

/** Switch to a named page ('home' | 'profile'). */
function showPage(name) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById('page-' + name).classList.add('active');
  backBtn.style.display = name === 'home' ? 'none' : 'block';
}

backBtn.addEventListener('click', () => showPage('home'));

// ── Detect page type on load ──────────────────────────────────────────────────

chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  const url = tab?.url || '';
  if (url.includes('linkedin.com')) {
    document.getElementById('btn-autofill').disabled = true;
    document.getElementById('autofillHint').style.display = 'block';
  }
});

// ── Tab switching ─────────────────────────────────────────────────────────────

let _contactData = null; // holds last extracted profile data

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('pane-' + tab.dataset.pane).classList.add('active');
  });
});

// ── Contact: Save button ──────────────────────────────────────────────────────
// Extracts profile data from the current page, then POSTs to Google Sheet.

document.getElementById('saveContactBtn').addEventListener('click', () => {
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    const url = tab?.url || '';
    if (!url.includes('linkedin.com/in/') || url.includes('/jobs/')) {
      return setStatus('contactStatus', 'Open a LinkedIn profile page first.', true);
    }

    setStatus('contactStatus', 'Reading profile…');

    chrome.scripting.executeScript(
      { target: { tabId: tab.id }, func: extractProfileData },
      results => {
        if (chrome.runtime.lastError) {
          return setStatus('contactStatus', '❌ ' + chrome.runtime.lastError.message, true);
        }
        const res = results?.[0]?.result;
        if (!res) return setStatus('contactStatus', '❌ Could not read profile.', true);

        chrome.storage.sync.get(['scriptUrl'], data => {
          const scriptUrl = data.scriptUrl || '';
          if (!scriptUrl) return setStatus('contactStatus', '❌ Add Script URL in Profile settings.', true);
          const contactUrl = scriptUrl + '?sheet=Contacts';

          const u = v => v || 'unknown';
          const row = {
            date        : new Date().toISOString().slice(0, 10),
            name        : u(res.name),
            status      : document.getElementById('c-status').value,
            title       : u(res.title),
            location    : u(res.location),
            topSkills   : u(res.topSkills),
            experience  : u(res.experience),
            education   : u(res.education),
            englishLevel: u(res.englishLevel),
            profileUrl  : u(res.profileUrl),
            extra       : document.getElementById('c-extra').value.trim() || 'unknown',
          };

          fetch(contactUrl, {
            method : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body   : JSON.stringify(row),
          })
            .then(r => r.json())
            .then(r => setStatus('contactStatus', r.success ? '✅ Saved to Sheet!' : '❌ ' + r.error, !r.success))
            .catch(() => setStatus('contactStatus', '❌ Could not reach Google Sheet.', true));
        });
      }
    );
  });
});

// ── Home: Profile button ──────────────────────────────────────────────────────

document.getElementById('btn-profile').addEventListener('click', () => {
  chrome.storage.sync.get(FIELDS, data => {
    FIELDS.forEach(id => {
      const el = document.getElementById(id);
      if (el && data[id]) el.value = data[id];
    });
  });
  showPage('profile');
});

// ── Home: Autofill button ─────────────────────────────────────────────────────

document.getElementById('btn-autofill').addEventListener('click', () => {
  chrome.storage.sync.get(FIELDS, data => {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      chrome.scripting.executeScript(
        { target: { tabId: tab.id, allFrames: true }, func: fillPageWithData, args: [data] },
        results => {
          if (chrome.runtime.lastError) {
            return setStatus('homeStatus', 'Cannot fill this page.', true);
          }
          const count = (results || []).reduce((sum, r) => sum + (r?.result ?? 0), 0);
          setStatus('homeStatus', count > 0 ? `Filled ${count} field(s)` : 'No matching fields found.');
        }
      );
    });
  });
});

// ── Home: Save job button ─────────────────────────────────────────────────────
// Copies tab-separated: Date, Email, Company, Title, URL, Platform, Location, Salary, Recruiter

document.getElementById('btn-save').addEventListener('click', () => {
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    const source = getJobSource(tab?.url);
    if (!source) {
      return setStatus('homeStatus', 'Open a LinkedIn, Greenhouse, Indeed, or Glassdoor jobs page first.', true);
    }

    setStatus('homeStatus', 'Saving job…');

    chrome.storage.sync.get(['email', 'scriptUrl'], (data) => {
      const email     = data.email     || 'unknown';
      const scriptUrl = data.scriptUrl || '';
      const date      = new Date().toISOString().slice(0, 10);

      chrome.scripting.executeScript(
        { target: { tabId: tab.id }, func: extractJobData },
        results => {
          if (chrome.runtime.lastError) return setStatus('homeStatus', 'Cannot read this page.', true);
          const res = results?.[0]?.result;
          if (!res) return setStatus('homeStatus', 'Could not read job.', true);

          const u = v => v || 'unknown';
          const row = {
            email    : u(email),
            date,
            company  : u(res.company),
            title    : u(res.title),
            url      : u(res.url),
            platform : u(source.platform),
            location : u(res.location),
            salary   : u(res.salary),
            status   : 'Applied',
            recruiter: u(res.recruiter),
          };

          if (scriptUrl) {
            // POST to Google Apps Script → Google Sheet
            fetch(scriptUrl, {
              method : 'POST',
              headers: { 'Content-Type': 'application/json' },
              body   : JSON.stringify(row),
            })
              .then(r => r.json())
              .then(r => setStatus('homeStatus', r.success ? '✅ Saved to Sheet!' : '❌ Sheet error: ' + r.error, !r.success))
              .catch(() => setStatus('homeStatus', '❌ Could not reach Google Sheet.', true));
          } else {
            // Fallback: copy to clipboard if no script URL configured
            const text = Object.values(row).join('\t');
            navigator.clipboard.writeText(text)
              .then(() => setStatus('homeStatus', 'Copied! (Set Script URL in Profile to save to Sheet)'))
              .catch(() => setStatus('homeStatus', 'Clipboard write failed.', true));
          }
        }
      );
    });
  });
});

// ── Home: Copy button ─────────────────────────────────────────────────────────
// Copies: Job Title / Company / Description

document.getElementById('btn-copy').addEventListener('click', () => {
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    const source = getJobSource(tab?.url);
    if (!source) {
      return setStatus('homeStatus', 'Open a LinkedIn, Greenhouse, Indeed, Glassdoor, or Freelancer jobs page first.', true);
    }

    setStatus('homeStatus', 'Reading job…');

    const isFreelancer = source.label === 'Freelancer';

    if (isFreelancer) {
      chrome.scripting.executeScript(
        { target: { tabId: tab.id }, files: source.files },
        () => {
          if (chrome.runtime.lastError) return setStatus('homeStatus', 'Cannot read this page.', true);
          chrome.scripting.executeScript(
            { target: { tabId: tab.id }, func: () => CareerDog.extractJob() },
            results => {
              if (chrome.runtime.lastError) return setStatus('homeStatus', 'Cannot read this page.', true);
              const res = results?.[0]?.result;
              if (!res) return setStatus('homeStatus', 'Could not read job.', true);

              const lines = [];
              if (res.title)       lines.push(`Job Title: ${res.title}`);
              if (res.budget)      lines.push(`Budget: ${res.budget}`);
              if (res.description) { lines.push(''); lines.push(res.description); }
              if (res.skills)      { lines.push(''); lines.push(`Skills Required: ${res.skills}`); }
              if (res.clientInfo)  { lines.push(''); lines.push(`About the Client: ${res.clientInfo}`); }

              navigator.clipboard.writeText(lines.join('\n').trim())
                .then(() => setStatus('homeStatus', 'Copied to clipboard!'))
                .catch(() => setStatus('homeStatus', 'Clipboard write failed.', true));
            }
          );
        }
      );
    } else {
      chrome.scripting.executeScript(
        { target: { tabId: tab.id }, func: extractJobData },
        results => {
          if (chrome.runtime.lastError) return setStatus('homeStatus', 'Cannot read this page.', true);
          const res = results?.[0]?.result;
          if (!res) return setStatus('homeStatus', 'Could not read job.', true);
          const text = [
            `Job Title: ${res.title}`,
            `Company: ${res.company}`,
            '',
            res.description,
          ].join('\n').trim();
          navigator.clipboard.writeText(text)
            .then(() => setStatus('homeStatus', 'Copied to clipboard!'))
            .catch(() => setStatus('homeStatus', 'Clipboard write failed.', true));
        }
      );
    }
  });
});

// ── Profile: Save button ──────────────────────────────────────────────────────

document.getElementById('saveBtn').addEventListener('click', () => {
  const data = {};
  FIELDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) data[id] = el.value.trim();
  });
  chrome.storage.sync.set(data, () => setStatus('profileStatus', 'Saved!'));
});

// ═════════════════════════════════════════════════════════════════════════════
// INJECTED FUNCTION  (runs inside the target page – must be self-contained)
// Fills visible form inputs using heuristic label/attribute matching.
// Handles React/Vue state via native value setters + synthetic events.
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// INJECTED FUNCTION – extractJobData
// Runs inside the target page. Fully self-contained (no external dependencies).
// Returns { title, company, url, description, location, salary, recruiter }
// ═════════════════════════════════════════════════════════════════════════════

function extractJobData() {
  function queryFirst(selectors) {
    for (const sel of selectors) {
      try { const el = document.querySelector(sel); if (el?.textContent.trim()) return el; } catch (_) {}
    }
    return null;
  }

  function toText(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll('[aria-hidden="true"], button, svg, img, style, script').forEach(n => n.remove());
    clone.querySelectorAll('p, div, br, h1, h2, h3, h4, h5').forEach(n => n.after(document.createTextNode('\n')));
    clone.querySelectorAll('li').forEach(n => { n.prepend(document.createTextNode('• ')); n.after(document.createTextNode('\n')); });
    return clone.textContent.split('\n').map(l => l.trim())
      .reduce((a, l) => { if (l === '' && a[a.length - 1] === '') return a; a.push(l); return a; }, [])
      .join('\n').trim();
  }

  // ── Job ID & URL ────────────────────────────────────────────────────────────
  let jobId = location.pathname.match(/\/jobs\/view\/(\d+)/)?.[1]
           || new URLSearchParams(location.search).get('currentJobId');
  if (!jobId) {
    const card = document.querySelector('[data-job-id], [data-occludable-job-id]');
    jobId = card?.dataset.jobId || card?.dataset.occludableJobId
         || card?.querySelector('a[href*="/jobs/view/"]')?.href.match(/\/jobs\/view\/(\d+)/)?.[1];
  }
  const jobUrl = jobId ? `${location.origin}/jobs/view/${jobId}/` : location.href;
  const onDirectPage = location.pathname.includes('/jobs/view/');

  // ── Title ───────────────────────────────────────────────────────────────────
  let title = '';
  if (!onDirectPage && jobId) {
    const a = document.querySelector(`a[href*="/jobs/view/${jobId}"]`);
    const t = a?.textContent.trim();
    if (t && t.length > 2 && t.length < 200) title = t;
  }
  if (!title && onDirectPage) title = document.querySelector('h1')?.textContent.trim() || '';
  if (!title) {
    const raw = document.querySelector('meta[property="og:title"]')?.content || document.title || '';
    const s = raw.replace(/\s*\|\s*LinkedIn\s*$/i, '').trim();
    const m = s.match(/^(.+?)\s+at\s+(.+)$/i) || s.match(/^(.+?)\s+hiring\s+(.+?)(?:\s+in\s+.+)?$/i);
    const t2 = m ? (m[0].includes(' at ') ? m[1] : m[2]).trim() : s.split(/\s*\|\s*/)[0].trim();
    if (t2 && t2.toLowerCase() !== 'linkedin' && t2.toLowerCase() !== 'jobs') title = t2;
  }

  // ── Company ─────────────────────────────────────────────────────────────────
  let company = '';
  const compEl = queryFirst([
    '[data-testid="job-details-company-url"]',
    '[data-testid="inlineCompanyName"]',
    '.job-details-jobs-unified-top-card__company-name a',
    '.jobs-unified-top-card__company-name a',
    '.topcard__org-name-link',
    '[class*="company-name"] a',
    '[class*="companyName"] a',
    'a[href*="/company/"]',
  ]);
  if (compEl) company = compEl.textContent.trim();

  // ── Description ─────────────────────────────────────────────────────────────
  const descEl = queryFirst([
    '[data-testid="expandable-text-box"]',
    '#job-details',
    '.jobs-description__content',
    '.jobs-description-content__text',
    '.description__text--rich',
    '[class*="jobs-description__content"]',
    '[class*="job-description"]',
  ]);
  const description = toText(descEl);

  // ── Location ────────────────────────────────────────────────────────────────
  const locEl = queryFirst([
    '.job-details-jobs-unified-top-card__bullet',
    '.jobs-unified-top-card__bullet',
    '.topcard__flavor--bullet',
    '[class*="top-card"][class*="location"]',
  ]);
  const location2 = locEl?.textContent.trim() || '';

  // ── Salary ──────────────────────────────────────────────────────────────────
  // Only read from the fit-level preference buttons (e.g. "$50/hr - $60/hr").
  // Avoid #SALARY / jobs-details__salary-main-rail-card which shows benefits, not pay.
  let salary = '';
  const fitBtns = document.querySelectorAll('.job-details-fit-level-preferences button strong');
  for (const el of fitBtns) {
    const t = el.textContent.trim();
    if (/\$|£|€|¥|\/hr|\/yr|k\b|per hour|per year/i.test(t)) { salary = t; break; }
  }

  // ── Recruiter ───────────────────────────────────────────────────────────────
  const recEl = queryFirst([
    '.hirer-card__hirer-information a',
    '[class*="hirer-card"] a',
    '[class*="hiring-team"] a',
  ]);
  const recruiter = recEl?.textContent.trim() || '';

  if (!title) return null;
  return { title, company, url: jobUrl, description, location: location2, salary, recruiter };
}

// ═════════════════════════════════════════════════════════════════════════════
// INJECTED FUNCTION – extractProfileData
// Runs inside the LinkedIn /in/ profile page. Fully self-contained.
// Returns { name, title, location, topSkills, experience, education,
//           englishLevel, profileUrl }
// Strategy: class names are obfuscated hashes – use text content & structure.
// ═════════════════════════════════════════════════════════════════════════════

function extractProfileData() {
  try {
  // ── Profile URL ────────────────────────────────────────────────────────────
  const profileId  = location.pathname.match(/\/in\/([^/]+)/)?.[1] || '';
  const profileUrl = profileId ? `${location.origin}/in/${profileId}/` : location.href;

  // ── Name ───────────────────────────────────────────────────────────────────
  // LinkedIn puts the name in an <h2> inside the profile <a> link
  const nameLink = profileId
    ? document.querySelector(`a[href*="/in/${profileId}/"] h2`)
    : null;
  const name = nameLink?.textContent.trim()
    || document.querySelector('h1')?.textContent.trim() || '';

  // ── Top-card section ───────────────────────────────────────────────────────
  const topSection = nameLink?.closest('section') || document.querySelector('section');
  const topPs      = topSection ? [...topSection.querySelectorAll('p')] : [];

  // ── Headline / Title ───────────────────────────────────────────────────────
  // First <p> in topcard that is not a connection indicator ("· 1st"), not the
  // name itself, not digit-leading, not a follower count
  const title = topPs.find(p => {
    const t = p.textContent.trim();
    return t.length > 5 && !t.startsWith('·') && t !== name
        && !/^\d/.test(t) && !t.includes('follower')
        && !/^(he|she|they|ze|xe|ve|ey)\s*\/\s*(him|her|them|hir|xem|ver|em)\b/i.test(t);
  })?.textContent.trim() || '';

  // ── Location ───────────────────────────────────────────────────────────────
  // Strategy 1: <em> inside the location <p> (US-based profiles highlight country)
  // Strategy 2: first <p> in the div that also contains the "Contact info" link
  const locEm = topSection?.querySelector('em');
  const contactInfoLink = topSection?.querySelector('a[href*="contact-info"]');
  const locContainer = contactInfoLink?.closest('div');
  const profileLocation = locEm?.closest('p')?.textContent.trim()
    || locContainer?.querySelector('p')?.textContent.trim()
    || '';

  // ── Top Skills ────────────────────────────────────────────────────────────
  // "Top skills" label followed by the skills list in the About section
  const skillsLabel = [...document.querySelectorAll('p')]
    .find(p => p.textContent.trim() === 'Top skills');
  const topSkills = skillsLabel?.nextElementSibling?.textContent.trim() || '';

  // ── Experience (first item) ───────────────────────────────────────────────
  let experience = '';
  const expH2 = [...document.querySelectorAll('h2')]
    .find(h => h.textContent.trim() === 'Experience');
  if (expH2) {
    const expSection = expH2.closest('section');
    const companyLink = expSection?.querySelector('a[href*="/company/"]');
    if (companyLink) {
      // Walk up to a componentkey container (experience item root)
      let item = companyLink.parentElement;
      while (item && !item.getAttribute('componentkey')) item = item.parentElement;
      const ps = item ? [...item.querySelectorAll('p')] : [];
      const role        = ps[0]?.textContent.trim() || ''; // "Information Technology"
      const companyLine = ps[1]?.textContent.trim() || ''; // "Southwest Airlines · Full-time"
      experience = [role, companyLine].filter(Boolean).join(' / ');
    }
  }

  // ── Education (first item) ────────────────────────────────────────────────
  let education = '';
  const eduH2 = [...document.querySelectorAll('h2')]
    .find(h => h.textContent.trim() === 'Education');
  if (eduH2) {
    const eduSection = eduH2.closest('section');
    const schoolLink = eduSection?.querySelector('a[href*="/school/"]');
    if (schoolLink) {
      let item = schoolLink.parentElement;
      while (item && !item.getAttribute('componentkey')) item = item.parentElement;
      const ps = item ? [...item.querySelectorAll('p')] : [];
      // [0] school name, [1] degree, [2] dates
      education = ps.slice(0, 3).map(p => p.textContent.trim()).filter(Boolean).join(' / ');
    }
  }

  // ── Languages – English level ─────────────────────────────────────────────
  let englishLevel = '';
  const langH2 = [...document.querySelectorAll('h2')]
    .find(h => h.textContent.trim() === 'Languages');
  if (langH2) {
    const langSection = langH2.closest('section');
    const langPs = [...(langSection?.querySelectorAll('p') || [])];
    for (let i = 0; i < langPs.length; i++) {
      if (langPs[i].textContent.trim() === 'English') {
        englishLevel = langPs[i + 1]?.textContent.trim() || '';
        break;
      }
    }
  }

  return { name, title, location: profileLocation, topSkills, experience, education, englishLevel, profileUrl };
  } catch (e) {
    console.error('[CareerDog extractProfileData]', e);
    return null;
  }
}

function fillPageWithData(userData) {
  const fullName = [userData.firstName, userData.lastName].filter(Boolean).join(' ');
  const resolved = { ...userData, fullName };

  const MATCHERS = [
    { keys: ['first_name', 'firstname', 'fname', 'given_name', 'givenname', 'first-name'], dataKey: 'firstName' },
    { keys: ['last_name', 'lastname', 'lname', 'family_name', 'familyname', 'surname', 'last-name'], dataKey: 'lastName' },
    { keys: ['full_name', 'fullname', 'full-name', 'your_name', 'yourname', 'name'], dataKey: 'fullName' },
    { keys: ['email', 'e-mail', 'email_address', 'emailaddress'], dataKey: 'email' },
    { keys: ['phone', 'telephone', 'tel', 'mobile', 'cell', 'phone_number', 'phonenumber'], dataKey: 'phone' },
    { keys: ['linkedin', 'linkedin_url', 'linkedinurl', 'linkedin_profile', 'linkedin-url'], dataKey: 'linkedin' },
    { keys: ['location', 'city', 'citystate', 'city_state', 'current_location', 'region'], dataKey: 'location' },
    { keys: ['zip', 'zipcode', 'zip_code', 'postal', 'postalcode', 'postal_code'], dataKey: 'zipCode' },
    { keys: ['address', 'street', 'street_address', 'streetaddress', 'addr'], dataKey: 'address' },
  ];

  function norm(str) {
    return (str || '').toLowerCase().replace(/[\s_-]/g, '');
  }

  function matches(input, matcher) {
    const candidates = [
      input.name, input.id, input.placeholder,
      input.getAttribute('aria-label'),
      input.getAttribute('data-field'),
      input.getAttribute('data-testid'),
      input.getAttribute('autocomplete'),
    ].map(norm);

    if (input.id) {
      try {
        const lbl = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
        if (lbl) candidates.push(norm(lbl.textContent));
      } catch (_) {}
    }
    const wl = input.closest('label');
    if (wl) candidates.push(norm(wl.textContent));
    const container = input.closest('div, li, section, fieldset, p');
    if (container) {
      const lbl = container.querySelector('label, [class*="label"], [class*="Label"]');
      if (lbl) candidates.push(norm(lbl.textContent));
    }

    return matcher.keys.some(k => candidates.some(c => c.includes(norm(k))));
  }

  function isPhoneLibraryInput(input) {
    const container = input.closest(
      '.react-tel-input, .react-international-phone, .intl-tel-input, ' +
      '[class*="PhoneInput"], [class*="phone-input"], [class*="phoneInput"]'
    );
    if (container) return true;
    const parent = input.parentElement;
    if (parent) {
      const hasFlagSibling = parent.querySelector(
        '.flag-dropdown, .country-selector, [class*="flag"], ' +
        '[class*="country-code"], [class*="countryCode"], ' +
        '[class*="dial-code"], [class*="dialCode"]'
      );
      if (hasFlagSibling) return true;
    }
    return false;
  }

  function stripCountryCode(phone) {
    return phone.replace(/^\+\d{1,3}[\s\-.(]?/, '').trim() || phone;
  }

  function fill(input, value) {
    input.focus();
    const proto = input.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;

    if (isPhoneLibraryInput(input)) {
      const localNumber = stripCountryCode(value);
      input.select?.();
      const inserted = document.execCommand('insertText', false, localNumber);
      if (!inserted) {
        if (setter) setter.call(input, localNumber);
        else input.value = localNumber;
      }
    } else {
      if (setter) setter.call(input, value);
      else input.value = value;
    }

    ['input', 'change', 'blur'].forEach(e =>
      input.dispatchEvent(new Event(e, { bubbles: true }))
    );
  }

  const inputs = Array.from(document.querySelectorAll(
    'input:not([type=hidden]):not([type=submit]):not([type=button])' +
    ':not([type=checkbox]):not([type=radio]):not([type=file]), textarea'
  ));

  const filled = new Set();
  let count = 0;

  for (const matcher of MATCHERS) {
    const value = resolved[matcher.dataKey];
    if (!value) continue;
    for (const input of inputs) {
      if (filled.has(input)) continue;
      if (matches(input, matcher)) {
        if (input.value.trim()) {
          filled.add(input);
        } else {
          fill(input, value);
          filled.add(input);
          count++;
        }
      }
    }
  }

  return count;
}
