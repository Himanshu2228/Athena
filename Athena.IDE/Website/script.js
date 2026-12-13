const yearEl = document.getElementById('year');
if (yearEl) {
  yearEl.textContent = String(new Date().getFullYear());
}

const navToggle = document.querySelector('.nav-toggle');
const navLinks = document.getElementById('nav-links');
if (navToggle && navLinks) {
  navToggle.addEventListener('click', () => {
    const open = navLinks.classList.toggle('is-open');
    navToggle.setAttribute('aria-expanded', String(open));
  });
}

const filterButtons = document.querySelectorAll('.filter-btn');
const cards = document.querySelectorAll('.card');
filterButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const category = btn.getAttribute('data-filter') || 'all';
    filterButtons.forEach(b => b.classList.toggle('is-active', b === btn));
    cards.forEach(card => {
      const match = category === 'all' || card.getAttribute('data-category') === category;
      card.classList.toggle('is-hidden', !match);
    });
  });
});

const contactForm = document.getElementById('contact-form');
const statusEl = document.getElementById('form-status');
if (contactForm && statusEl) {
  contactForm.addEventListener('submit', event => {
    event.preventDefault();
    const formData = new FormData(contactForm);
    const name = String(formData.get('name') || '').trim();
    const email = String(formData.get('email') || '').trim();
    const message = String(formData.get('message') || '').trim();

    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5) {
      statusEl.textContent = 'Please enter your name, a valid email, and a short message.';
      statusEl.classList.add('is-error');
      return;
    }

    statusEl.classList.remove('is-error');
    statusEl.textContent = `Thanks, ${name}! Your message has been queued.`;
    contactForm.reset();
  });
}

