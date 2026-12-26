import { useEffect } from 'react';
import { ArrowRight, BrainCircuit, CheckCircle2, ClipboardCheck, GraduationCap, ScanFace, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

const features = [
  { icon: BrainCircuit, title: 'AI-assisted exam creation', text: 'Build structured examinations with teacher review and control.' },
  { icon: ShieldCheck, title: 'Secure online examinations', text: 'Timed exams, controlled sessions, and automatic submission.' },
  { icon: ScanFace, title: 'Identity verification', text: 'Compare student identity photos and send uncertain matches for teacher review.' },
  { icon: ClipboardCheck, title: 'Smart marking and results', text: 'Support marking workflows and export student results to Excel.' },
];

export function PublicHomePage() {
  useEffect(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-eg-reveal]'));
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      elements.forEach(element => element.classList.add('eg-is-visible'));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('eg-is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -28px 0px' });
    elements.forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <main className="eg-home">
      <header className="eg-home-header eg-reveal" data-eg-reveal="down">
        <a className="eg-home-brand" href="/" aria-label="ExamGuard home"><BrandLogo size="lg" /></a>
        <nav className="eg-home-nav" aria-label="Main navigation">
          <a href="#features">Features</a><a href="#how-it-works">How it works</a>
        </nav>
        <a className="eg-home-header-cta" href="/portals">Get started <ArrowRight size={16}/></a>
      </header>

      <section className="eg-hero">
        <div className="eg-hero-copy eg-reveal" data-eg-reveal="left">
          <span className="eg-eyebrow"><Sparkles size={15}/> SMART EXAMINATION MANAGEMENT</span>
          <h1>Secure. Smart. <span>Fair.</span> Examinations.</h1>
          <p>One trusted platform to create, deliver, monitor, and manage examinations with confidence.</p>
          <div className="eg-hero-actions">
            <a className="eg-btn-primary" href="/instution-registration">Register your school <ArrowRight size={17}/></a>
            <a className="eg-btn-secondary" href="#features">Explore features</a>
          </div>
          <div className="eg-hero-proof"><span><CheckCircle2 size={16}/> Teacher-supervised AI</span><span><CheckCircle2 size={16}/> Secure exam workflows</span></div>
        </div>
        <div className="eg-hero-visual eg-reveal" data-eg-reveal="right">
          <img className="eg-hero-photo" src="/eg-assets/students-computer-exam.jpg" alt="Students at Kagugu Primary School in Kigali using classroom laptops" fetchPriority="high" decoding="async" onError={(event) => { const image = event.currentTarget; image.onerror = null; image.src = "/eg-assets/students-computer-exam-desktop.svg"; }} />
          <div className="eg-photo-label"><span className="eg-photo-label-icon"><ShieldCheck size={19}/></span><span><b>Confidence in every exam</b><small>Secure • Smart • Fair</small></span></div>
          <div className="eg-floating-stat"><span><Users size={17}/></span><div><b>Connected learning</b><small>Students and teachers</small></div></div>
        </div>
      </section>

      <section className="eg-trust-strip eg-reveal" data-eg-reveal="up" aria-label="Platform capabilities">
        <div><ShieldCheck/><span><b>Secure by design</b><small>Responsible exam controls</small></span></div>
        <div><BrainCircuit/><span><b>AI-assisted</b><small>People remain in control</small></span></div>
        <div><GraduationCap/><span><b>Built for education</b><small>School-focused workflows</small></span></div>
      </section>

      <section className="eg-section eg-features" id="features">
        <div className="eg-section-heading eg-reveal" data-eg-reveal="up"><span className="eg-eyebrow">ONE CONNECTED PLATFORM</span><h2>Everything needed for a better examination experience</h2><p>Tools that help institutions run organized exams while keeping teachers in charge of important decisions.</p></div>
        <div className="eg-feature-grid">{features.map(({icon:Icon,title,text}) => <article className="eg-feature-card eg-reveal" data-eg-reveal="up" key={title}><span className="eg-feature-icon"><Icon size={22}/></span><h3>{title}</h3><p>{text}</p></article>)}</div>
      </section>

      <section className="eg-how" id="how-it-works">
        <div className="eg-how-photo eg-reveal" data-eg-reveal="left">
          <img src="/eg-assets/teacher-computer-class.jpg" alt="Rwandan teacher leading a classroom of students using laptops" loading="lazy" decoding="async" onError={(event) => { const image = event.currentTarget; image.onerror = null; image.src = "/eg-assets/teacher-computer-class-desktop.svg"; }} />
        </div>
        <div className="eg-how-copy eg-reveal" data-eg-reveal="right"><span className="eg-eyebrow">A CLEARER WAY TO EXAMINE</span><h2>Technology that supports teachers and students.</h2><p>ExamGuard brings examination preparation, secure delivery, identity review, marking, and reporting into one connected workflow.</p><ul><li><CheckCircle2/> Teachers review important AI-assisted decisions.</li><li><CheckCircle2/> Students access exams through their assigned accounts.</li><li><CheckCircle2/> Institutions get clearer examination oversight.</li></ul></div>
      </section>

      <footer className="eg-home-footer eg-reveal" data-eg-reveal="up"><div><BrandLogo size="sm"/><p>Secure. Smart. Fair. Examinations.</p></div><div className="eg-footer-links"><a href="#features">Features</a><a href="mailto:support@examguard.rw">Help &amp; Support</a></div><small>© {new Date().getFullYear()} ExamGuard. All rights reserved. Photos: Brian Jordan / One Laptop per Child (CC BY 2.0); RudolfSimon (CC BY-SA 3.0). <a href="https://commons.wikimedia.org/wiki/File:Kagugu_Classroom_(4844912130).jpg" target="_blank" rel="noreferrer">Photo 1 source</a> · <a href="https://commons.wikimedia.org/wiki/File:OLPC_Laptops_at_school_in_Rwanda2.jpg" target="_blank" rel="noreferrer">Photo 2 source</a>.</small></footer>
    </main>
  );
}


export function PortalLoginPage() {
  const options = [
    { title: 'Institution', description: 'Manage your school, staff, and examination activity.', href: '/instutition' },
    { title: 'Teacher', description: 'Create exams, review identity checks, and manage marks.', href: '/teacher' },
    { title: 'IT Teacher', description: 'Manage student accounts, staff, and school technology.', href: '/it-teacher' },
    { title: 'Student', description: 'Access your examinations and view your learning activity.', href: '/student' },
  ];
  return <main className="eg-home"><header className="eg-home-header"><a className="eg-home-brand" href="/"><BrandLogo size="lg" /></a><a className="eg-home-header-cta" href="/">Home</a></header><section className="eg-section eg-portals" id="portals"><div className="eg-section-heading"><span className="eg-eyebrow">EXAMGUARD ACCESS</span><h2>Choose your ExamGuard portal</h2><p>Sign in through the workspace that matches your role.</p></div><div className="eg-portal-grid">{options.map(({title,description,href}) => <a className="eg-portal-card" href={href} key={title}><span className="eg-portal-text"><b>{title}</b><small>{description}</small></span><span className="eg-portal-arrow"><ArrowRight size={18}/></span></a>)}</div></section><footer className="eg-home-footer"><div><BrandLogo size="sm"/><p>Secure. Smart. Fair. Examinations.</p></div><small>© {new Date().getFullYear()} ExamGuard. All rights reserved.</small></footer></main>;
}
