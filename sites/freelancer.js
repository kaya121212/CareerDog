// ─────────────────────────────────────────────────────────────────────────────
// sites/freelancer.js – CareerDog extractor for Freelancer.com project pages
//
// Supports:
//   https://www.freelancer.com/projects/.../details
//
// Returns { title, company, description, url, skills, budget, clientInfo }
//
// Depends on: shared/utils.js (CareerDog.toText, CareerDog.register)
// ─────────────────────────────────────────────────────────────────────────────

(function () {
  const LOG = (...a) => console.log('[CareerDog Freelancer]', ...a);

  function extractJob() {
    LOG('── extractJob ──', location.href);

    // ── Title ────────────────────────────────────────────────────────────────
    const title = document.querySelector('h1')?.textContent.trim() || '';
    if (!title) return Promise.reject('NOT_FOUND');

    // ── Description ─────────────────────────────────────────────────────────
    const descEl = document.querySelector('app-project-details-description');
    const description = descEl ? CareerDog.toText(descEl) : '';

    // ── Skills ───────────────────────────────────────────────────────────────
    const skillEls = document.querySelectorAll(
      'app-project-details-skills fl-tag .Content'
    );
    const skills = [...skillEls].map(el => el.textContent.trim()).filter(Boolean).join(', ');

    // ── Budget ───────────────────────────────────────────────────────────────
    const budgetEl = document.querySelector('app-project-details-budget p');
    const budget = budgetEl?.textContent.trim().replace(/\s+/g, ' ') || '';

    // ── Client info ──────────────────────────────────────────────────────────
    const employerCard = document.querySelector('app-employer-info');
    const clientParts = [];

    if (employerCard) {
      // Location (city, country)
      const locationEl = employerCard.querySelector('fl-icon[data-name="ui-pin-location"] + p, fl-icon[data-name="ui-pin-location"] ~ p');
      const cityEl = employerCard.querySelector('p');
      // Walk all <p> elements in the card for location lines
      const allPs = [...employerCard.querySelectorAll('p')];
      // City is usually first p, country flag label is next
      const cityText = allPs[0]?.textContent.trim();
      const countryText = allPs[1]?.textContent.trim();
      if (cityText) clientParts.push(cityText);
      if (countryText && countryText !== cityText) clientParts.push(countryText);

      // Rating
      const ratingEl = employerCard.querySelector('.ValueBlock');
      const rating = ratingEl?.textContent.trim();
      if (rating) clientParts.push(`★ ${rating}`);

      // Review count
      const reviewEl = employerCard.querySelector('fl-review-count span');
      const reviews = reviewEl?.textContent.trim();
      if (reviews) clientParts.push(`${reviews} reviews`);

      // Member since
      const memberEl = [...employerCard.querySelectorAll('p')]
        .find(p => p.textContent.includes('Member since'));
      if (memberEl) clientParts.push(memberEl.textContent.trim());
    }

    const clientInfo = clientParts.join(', ');

    LOG('── result ──', { title, budget, skills, clientInfo });
    return Promise.resolve({
      title,
      company: '',
      description,
      url: location.href,
      skills,
      budget,
      clientInfo,
    });
  }

  CareerDog.register('__careerDogFreelancer', extractJob, 'Freelancer');
})();
