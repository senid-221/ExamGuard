import { useState } from 'react';
import { Menu, X, Phone, ArrowRight, Home, Star, Mail, ShieldCheck, FileText } from 'lucide-react';
import { BrandLogo } from './BrandLogo';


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
  const closeMenu = () => setMobileMenuOpen(false);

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
          </a>
          <a className="eg-reference-header-register" href="/institution/register">Register School</a>
          <label className="eg-reference-language">
            <span className="eg-reference-sr-only">Select language</span>
            <select aria-label="Select language" defaultValue="en">
              <option value="en">🇬🇧 EN</option>
              <option value="rw">🇷🇼 RW</option>
            </select>
          </label>
          <nav id="eg-reference-mobile-menu" className={mobileMenuOpen ? 'eg-reference-mobile-menu is-open' : 'eg-reference-mobile-menu'} aria-label="Main navigation">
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
        <div className="eg-reference-students">
          <img
            src="/eg-assets/file_0000000022e09211b07a266a4905c921.png?v=20261227"
            alt="Students taking an online examination on individual laptops"
            fetchPriority="high"
            decoding="async"
          />
        </div>
        <a className="eg-reference-register-school" href="/institution/register">Register School</a>
        <div className="eg-reference-inset">
          <img
            src="/eg-assets/file_000000000fb4921198d820754f9409d2.png?v=20261227"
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
