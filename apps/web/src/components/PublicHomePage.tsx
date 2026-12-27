import { useEffect, useState } from 'react';
import { Menu, X, Phone, ArrowRight, Home, Star, Mail, ShieldCheck, FileText } from 'lucide-react';
import { BrandLogo } from './BrandLogo';


const homepageSlides = [
  {
    src: '/eg-assets/file_0000000086c4921187b9eb83d243d451.png',
    alt: 'Students taking an online examination on individual laptops',
  },
  {
    src: '/eg-assets/slider-students-classroom.jpg',
    alt: 'Students working together on a laptop with classroom support',
  },
  {
    src: '/eg-assets/slider-students-library.jpg',
    alt: 'Students using a laptop for focused digital learning in a library',
  },
  {
    src: '/eg-assets/slider-students-study.jpg',
    alt: 'Students collaborating around a laptop during study and exam preparation',
  },
];

const footerLinks = [
  { label: 'About Us', href: '#about', icon: Home },
  { label: 'Features', href: '#features', icon: Star },
  { label: 'Contact', href: 'mailto:support@examguard.rw', icon: Mail },
  { label: 'Privacy Policy', href: '/privacy-policy', icon: ShieldCheck },
  { label: 'Terms & Conditions', href: '/terms', icon: FileText },
];

const accessAreas = [
  { title: 'Institution', description: 'Manage your school, staff, and examination activity.', href: '/institution-login' },
  { title: 'Teacher', description: 'Create exams, review identity checks, and manage marks.', href: '/teacher-login' },
  { title: 'IT Teacher', description: 'Manage student accounts, staff, and school technology.', href: '/it-teacher-login' },
  { title: 'Student', description: 'Access assigned examinations and view your activity.', href: '/student/login' },
];

export function PublicHomePage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [sliderPaused, setSliderPaused] = useState(false);
  const [sliderHovered, setSliderHovered] = useState(false);
  const closeMenu = () => setMobileMenuOpen(false);

  useEffect(() => {
    if (sliderPaused || sliderHovered || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setActiveSlide(current => (current + 1) % homepageSlides.length);
    }, 5600);
    return () => window.clearInterval(timer);
  }, [sliderPaused, sliderHovered]);

  const showPreviousSlide = () => setActiveSlide(current => (current - 1 + homepageSlides.length) % homepageSlides.length);
  const showNextSlide = () => setActiveSlide(current => (current + 1) % homepageSlides.length);

  return (
    <main className="eg-reference-home">
      <header className="eg-reference-header">
        <div className="eg-reference-header-inner">
          <button
            className="eg-reference-menu-toggle"
            type="button"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="eg-reference-mobile-menu"
            onClick={() => setMobileMenuOpen(open => !open)}
          >
            {mobileMenuOpen ? <X size={27} /> : <Menu size={30} />}
          </button>
          <a className="eg-reference-brand" href="/" aria-label="ExamGuard home">
            <BrandLogo size="lg" />
            <span>ExamGuard</span>
          </a>
          <nav id="eg-reference-mobile-menu" className={mobileMenuOpen ? 'eg-reference-mobile-menu is-open' : 'eg-reference-mobile-menu'} aria-label="Mobile navigation">
            {footerLinks.map(link => (
              <a key={link.label} href={link.href} onClick={closeMenu}>{link.label}</a>
            ))}
            <a href="/portals" onClick={closeMenu}>Login portals <ArrowRight size={16} /></a>
          </nav>
        </div>
      </header>

      <section className="eg-reference-hero" aria-labelledby="eg-reference-title">
        <div className="eg-reference-copy">
          <h1 id="eg-reference-title">EXAM GUARD</h1>
          <p>An online, secure and reliable examination system for schools and institutions.</p>
          <div className="eg-reference-actions">
            <a className="eg-reference-button eg-reference-button-start" href="/student/login">START EXAM</a>
            <a className="eg-reference-button eg-reference-button-login" href="/portals">LOGIN</a>
          </div>
        </div>
        <div
          className="eg-reference-students eg-reference-slider"
          role="region"
          aria-roledescription="carousel"
          aria-label="ExamGuard students and digital examination photos"
          onMouseEnter={() => setSliderHovered(true)}
          onMouseLeave={() => setSliderHovered(false)}
        >
          <div
            className="eg-reference-slider-track"
            style={{ transform: `translateX(-${activeSlide * (100 / homepageSlides.length)}%)` }}
          >
            {homepageSlides.map((slide, index) => (
              <div className="eg-reference-slide" key={slide.src} aria-hidden={activeSlide !== index}>
                <img
                  src={slide.src}
                  alt={slide.alt}
                  fetchPriority={index === 0 ? 'high' : 'auto'}
                  loading={index === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                />
              </div>
            ))}
          </div>
          <div className="eg-reference-slider-controls">
            <button type="button" className="eg-reference-slider-control" onClick={showPreviousSlide} aria-label="Previous photo">
              <ArrowRight className="eg-reference-slider-previous" size={18} />
            </button>
            <div className="eg-reference-slider-dots" aria-label="Choose a photo">
              {homepageSlides.map((slide, index) => (
                <button
                  key={slide.src}
                  type="button"
                  className={activeSlide === index ? 'eg-reference-slider-dot is-active' : 'eg-reference-slider-dot'}
                  onClick={() => setActiveSlide(index)}
                  aria-label={`Show photo ${index + 1}`}
                  aria-current={activeSlide === index ? 'true' : undefined}
                />
              ))}
            </div>
            <button type="button" className="eg-reference-slider-control" onClick={showNextSlide} aria-label="Next photo">
              <ArrowRight size={18} />
            </button>
            <button
              type="button"
              className="eg-reference-slider-control"
              onClick={() => setSliderPaused(paused => !paused)}
              aria-label={sliderPaused ? 'Resume photo slideshow' : 'Pause photo slideshow'}
              aria-pressed={sliderPaused}
            >
              {sliderPaused ? <span className="eg-reference-slider-play" /> : <span className="eg-reference-slider-pause" />}
            </button>
          </div>
        </div>
        <div className="eg-reference-inset">
          <img
            src="/eg-assets/file_0000000060fc9211ac1592d508140372.png"
            alt="A student working on a laptop in a classroom"
            loading="lazy"
          />
        </div>
      </section>

      <footer className="eg-reference-footer">
        <div className="eg-reference-footer-inner">
          <a className="eg-reference-footer-brand" href="/" aria-label="ExamGuard home">
            <BrandLogo size="sm" />
            <span><strong>ExamGuard</strong><small>Exam with Confidence</small></span>
          </a>
          <nav className="eg-reference-footer-links" aria-label="Footer navigation">
            {footerLinks.map(link => {
              const Icon = link.icon;
              return <a key={link.label} href={link.href}><Icon size={19} strokeWidth={2.5} /><span>{link.label}</span></a>;
            })}
          </nav>
          <div className="eg-reference-copyright">
            © {new Date().getFullYear()} <strong>ExamGuard.</strong> All rights reserved.
          </div>
          <a className="eg-reference-contact-mobile" href="mailto:support@examguard.rw"><Phone size={20} fill="currentColor" /> Contact</a>
        </div>
      </footer>
    </main>
  );
}

export function PortalLoginPage() {
  return (
    <main className="eg-purdue-home">
      <div className="site-navigation"><div className="container nav-inner"><a className="site-logo" href="/"><BrandLogo size="lg"/></a><a className="header-btn" href="/">Home</a></div></div>
      <section className="portal-home">
        <div className="container">
          <div className="section-title"><h4>EXAMGUARD ACCESS</h4><h1>Choose your ExamGuard portal.</h1><p>Sign in through the workspace that matches your role.</p></div>
          <div className="row">{accessAreas.map(({title,description,href}) => <div className="col-lg-3 col-sm-6 col-12" key={title}><a className="portal-card" href={href}><span><strong>{title}</strong><small>{description}</small></span><ArrowRight size={20}/></a></div>)}</div>
        </div>
      </section>
      <footer className="home-footer"><div className="container"><BrandLogo size="sm"/><div className="footer-bottom">© {new Date().getFullYear()} ExamGuard. All rights reserved.</div></div></footer>
    </main>
  );
}
