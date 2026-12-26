import { useEffect, useState } from 'react';
import { ArrowRight, BrainCircuit, ClipboardCheck, GraduationCap, ScanFace, ShieldCheck, Users, BookOpenCheck, Laptop, FileSpreadsheet, School, Sparkles, Menu, X, CheckCircle2, Lock, LineChart, UserRoundCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

const navLinks = [
  { label: 'Features', href: '#features' },
  { label: 'How it works', href: '#workflows' },
  { label: 'Portals', href: '#access' },
  { label: 'About', href: '#about' },
];

const highlights = [
  { icon: ShieldCheck, title: 'Secure by design', text: 'Exam-focused access controls' },
  { icon: BrainCircuit, title: 'AI-assisted', text: 'Teacher-reviewed decisions' },
  { icon: GraduationCap, title: 'School-focused', text: 'Workflows for education teams' },
  { icon: FileSpreadsheet, title: 'Clear reporting', text: 'Organized student results' },
];

const platformFeatures = [
  { icon: BrainCircuit, title: 'AI-assisted exam creation', text: 'Prepare structured examinations with teacher review and control.' },
  { icon: Lock, title: 'Secure online examinations', text: 'Timed exam sessions, controlled access, and automatic submission.' },
  { icon: UserRoundCheck, title: 'Identity verification', text: 'Compare student identity photos and send uncertain matches to teachers.' },
  { icon: ClipboardCheck, title: 'Marking and results', text: 'Support marking workflows and export student results to Excel.' },
];

const examWorkflows = [
  { icon: BookOpenCheck, title: 'Exam preparation', text: 'Teachers create, review, and organize assessments in one workspace.' },
  { icon: Laptop, title: 'Digital exam delivery', text: 'Students take assigned examinations through their own accounts.' },
  { icon: ScanFace, title: 'AI-assisted supervision', text: 'Proctoring signals help teachers review unusual exam activity.' },
  { icon: FileSpreadsheet, title: 'Results and reporting', text: 'Keep results organized and export marks for school records.' },
];

const accessAreas = [
  { icon: School, title: 'Institution', description: 'Manage your school, staff, and examination activity.', href: '/institution-login' },
  { icon: GraduationCap, title: 'Teacher', description: 'Create exams, review identity checks, and manage marks.', href: '/teacher-login' },
  { icon: Laptop, title: 'IT Teacher', description: 'Manage student accounts, staff, and school technology.', href: '/it-teacher-login' },
  { icon: Users, title: 'Student', description: 'Access assigned examinations and view your activity.', href: '/student/login' },
];

export function PublicHomePage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-mh-reveal]'));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) {
      elements.forEach(element => element.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    }), { threshold: 0.12, rootMargin: '0px 0px -40px' });
    elements.forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  const closeMenu = () => setMobileMenuOpen(false);

  return (
    <div className="mh-home">
      <header className={scrolled ? 'mh-nav is-scrolled' : 'mh-nav'}>
        <div className="mh-container mh-nav-inner">
          <a className="mh-brand" href="/" aria-label="ExamGuard home"><BrandLogo size="lg" /></a>
          <nav className={mobileMenuOpen ? 'mh-menu is-open' : 'mh-menu'} aria-label="Main navigation">
            <ul>
              {navLinks.map(link => <li key={link.href}><a href={link.href} onClick={closeMenu}>{link.label}</a></li>)}
              <li className="mh-menu-cta"><a className="mh-btn mh-btn-primary mh-btn-sm" href="/portals" onClick={closeMenu}>Get started <ArrowRight size={16} /></a></li>
            </ul>
          </nav>
          <div className="mh-nav-actions">
            <a className="mh-nav-signin" href="/student/login">Sign in</a>
            <a className="mh-btn mh-btn-primary mh-btn-sm" href="/portals">Get started <ArrowRight size={16} /></a>
            <button
              type="button"
              className="mh-menu-toggle"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mh-main-menu"
              onClick={() => setMobileMenuOpen(open => !open)}
            >
              {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
      </header>

      <section id="home" className="mh-hero">
        <div className="mh-container mh-hero-grid">
          <div className="mh-hero-copy" data-mh-reveal>
            <span className="mh-eyebrow"><Sparkles size={15} /> Smart examination management</span>
            <h1>Secure. Smart. <span>Fair.</span> Examinations.</h1>
            <p>One trusted platform to create, deliver, monitor, and manage examinations with confidence.</p>
            <div className="mh-hero-actions">
              <a className="mh-btn mh-btn-primary" href="/institution/register"><span>Register your school</span><ArrowRight size={17} /></a>
              <a className="mh-btn mh-btn-ghost" href="#features"><span>Explore features</span></a>
            </div>
            <ul className="mh-hero-points">
              <li><CheckCircle2 size={17} /> Teacher-reviewed AI decisions</li>
              <li><CheckCircle2 size={17} /> Built for real classrooms</li>
            </ul>
          </div>
          <div className="mh-hero-media" data-mh-reveal>
            <img
              src="/eg-assets/students-computer-exam.jpg"
              alt="Students at Kagugu Primary School in Kigali using classroom laptops"
              decoding="async"
              onError={event => { const image = event.currentTarget; image.onerror = null; image.src = '/eg-assets/students-computer-exam-desktop.svg'; }}
            />
            <div className="mh-float mh-float-a"><BrainCircuit size={20} /><div><b>Teacher-supervised AI</b><span>People remain in control</span></div></div>
            <div className="mh-float mh-float-b"><ShieldCheck size={20} /><div><b>Secure exam sessions</b><span>Structured digital assessments</span></div></div>
          </div>
        </div>

        <div className="mh-container">
          <div className="mh-highlights" data-mh-reveal>
            {highlights.map(({ icon: Icon, title, text }) => (
              <div className="mh-highlight" key={title}>
                <span className="mh-highlight-icon"><Icon size={19} /></span>
                <div><strong>{title}</strong><span>{text}</span></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="about" className="mh-section">
        <div className="mh-container mh-about">
          <div className="mh-about-media" data-mh-reveal>
            <img
              src="/eg-assets/teacher-computer-class.jpg"
              alt="Teacher supporting students using laptops in a classroom"
              loading="lazy"
              decoding="async"
              onError={event => { const image = event.currentTarget; image.onerror = null; image.src = '/eg-assets/teacher-computer-class-desktop.svg'; }}
            />
            <div className="mh-about-badge"><b>One platform</b><span>For the exam journey</span></div>
          </div>
          <div className="mh-about-copy" data-mh-reveal>
            <span className="mh-kicker">About ExamGuard</span>
            <h2>Examination management built around teachers and students.</h2>
            <p>ExamGuard brings examination preparation, secure delivery, identity review, marking, and reporting into one connected workflow.</p>
            <div className="mh-about-list">
              <div className="mh-about-item"><span className="mh-about-icon"><ShieldCheck size={22} /></span><div><h4>Secure exam delivery</h4><p>Timed assessments and controlled student exam sessions.</p></div></div>
              <div className="mh-about-item"><span className="mh-about-icon"><Users size={22} /></span><div><h4>People remain in control</h4><p>AI helps flag events while teachers review uncertain decisions.</p></div></div>
              <div className="mh-about-item"><span className="mh-about-icon"><ClipboardCheck size={22} /></span><div><h4>Clear school oversight</h4><p>Organized examination activity, marks, and reporting.</p></div></div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="mh-section mh-soft">
        <div className="mh-container">
          <div className="mh-heading" data-mh-reveal>
            <span className="mh-kicker">ExamGuard features</span>
            <h2>Tools for a better examination experience.</h2>
            <p>Support the complete examination process while keeping teachers in charge of important decisions.</p>
          </div>
          <div className="mh-grid mh-grid-4">
            {platformFeatures.map(({ icon: Icon, title, text }) => (
              <article className="mh-card" key={title} data-mh-reveal>
                <span className="mh-card-icon"><Icon size={24} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="workflows" className="mh-section">
        <div className="mh-container">
          <div className="mh-heading" data-mh-reveal>
            <span className="mh-kicker">One connected workflow</span>
            <h2>From exam preparation to results.</h2>
            <p>Purpose-built tools for each stage of school examinations.</p>
          </div>
          <div className="mh-grid mh-grid-4">
            {examWorkflows.map(({ icon: Icon, title, text }, index) => (
              <article className="mh-step" key={title} data-mh-reveal>
                <span className="mh-step-num">{String(index + 1).padStart(2, '0')}</span>
                <span className="mh-step-icon"><Icon size={22} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mh-section mh-soft">
        <div className="mh-container">
          <div className="mh-heading" data-mh-reveal>
            <span className="mh-kicker">Why ExamGuard</span>
            <h2>Designed for trusted digital examinations.</h2>
            <p>Connected tools help institutions organize exams without replacing human judgment.</p>
          </div>
          <div className="mh-grid mh-grid-3">
            <article className="mh-pillar" data-mh-reveal><span className="mh-pillar-icon"><ShieldCheck size={24} /></span><h3>Responsible exam controls</h3><p>Structured sessions, timing, and exam security workflows.</p></article>
            <article className="mh-pillar" data-mh-reveal><span className="mh-pillar-icon"><ScanFace size={24} /></span><h3>Teacher-reviewed AI</h3><p>Identity and proctoring signals support teacher review.</p></article>
            <article className="mh-pillar" data-mh-reveal><span className="mh-pillar-icon"><LineChart size={24} /></span><h3>Useful reporting</h3><p>Keep student marks organized and ready for export.</p></article>
          </div>
        </div>
      </section>

      <section id="access" className="mh-section">
        <div className="mh-container">
          <div className="mh-heading" data-mh-reveal>
            <span className="mh-kicker">ExamGuard access</span>
            <h2>One platform. The right workspace for every role.</h2>
            <p>Sign in through the workspace that matches your role and access the tools assigned to you.</p>
          </div>
          <div className="mh-grid mh-grid-4">
            {accessAreas.map(({ icon: Icon, title, description, href }) => (
              <a className="mh-portal" href={href} key={title} data-mh-reveal>
                <span className="mh-portal-icon"><Icon size={22} /></span>
                <div><strong>{title}</strong><small>{description}</small></div>
                <ArrowRight size={18} className="mh-portal-arrow" />
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="mh-cta-wrap">
        <div className="mh-container">
          <div className="mh-cta" data-mh-reveal>
            <div>
              <h2>Ready to run secure digital examinations?</h2>
              <p>Register your school and bring examination preparation, delivery, and results together.</p>
            </div>
            <a className="mh-btn mh-btn-light" href="/institution/register"><span>Register your school</span><ArrowRight size={17} /></a>
          </div>
        </div>
      </section>

      <footer className="mh-footer">
        <div className="mh-container">
          <div className="mh-footer-top">
            <div className="mh-footer-brand">
              <BrandLogo size="sm" />
              <p>Secure. Smart. Fair. Examinations.</p>
            </div>
            <nav className="mh-footer-links" aria-label="Footer navigation">
              <a href="#features">Features</a>
              <a href="#workflows">How it works</a>
              <a href="#access">Portals</a>
              <a href="mailto:support@examguard.rw">Help &amp; Support</a>
            </nav>
          </div>
          <div className="mh-footer-bottom">
            <span>© {new Date().getFullYear()} ExamGuard. All rights reserved.</span>
            <span>Photos: Brian Jordan / One Laptop per Child (CC BY 2.0); RudolfSimon (CC BY-SA 3.0).</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function PortalLoginPage() {
  return (
    <main className="eg-purdue-home">
      <div className="site-navigation"><div className="container nav-inner"><a className="site-logo" href="/"><BrandLogo size="lg"/></a><a className="header-btn" href="/">Home</a></div></div>
      <section className="portal-home">
        <div className="container">
          <div className="section-title"><h4>EXAMGUARD ACCESS</h4><h1>Choose your ExamGuard portal.</h1><p>Sign in through the workspace that matches your role.</p></div>
          <div className="row">{accessAreas.map(({icon:Icon,title,description,href}) => <div className="col-lg-3 col-sm-6 col-12" key={title}><a className="portal-card" href={href}><span><strong><Icon size={20} style={{display:'inline',verticalAlign:'middle',marginRight:9}}/>{title}</strong><small>{description}</small></span><ArrowRight size={20}/></a></div>)}</div>
        </div>
      </section>
      <footer className="home-footer"><div className="container"><BrandLogo size="sm"/><div className="footer-bottom">© {new Date().getFullYear()} ExamGuard. All rights reserved.</div></div></footer>
    </main>
  );
}
