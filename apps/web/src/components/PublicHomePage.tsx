import { ArrowRight, BookOpenCheck, BrainCircuit, CheckCircle2, ClipboardCheck, GraduationCap, ScanFace, ShieldCheck, Sparkles, Users, Building2, MonitorCog } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

const portals = [
  { title: 'Platform Admin', description: 'Manage the ExamGuard platform and institutions.', href: '/admin', icon: ShieldCheck },
  { title: 'Institution', description: 'Manage your school, staff, and examination activity.', href: '/instutition', icon: Building2 },
  { title: 'Teacher', description: 'Create exams, review identity checks, and manage marks.', href: '/teacher', icon: GraduationCap },
  { title: 'Student', description: 'Access your examinations and view your learning activity.', href: '/student', icon: BookOpenCheck },
];

const features = [
  { icon: BrainCircuit, title: 'AI-assisted exam creation', text: 'Build structured examinations with teacher review and control.' },
  { icon: ShieldCheck, title: 'Secure online examinations', text: 'Timed exams, controlled sessions, and automatic submission.' },
  { icon: ScanFace, title: 'Identity verification', text: 'Compare student identity photos and send uncertain matches for teacher review.' },
  { icon: ClipboardCheck, title: 'Smart marking and results', text: 'Support marking workflows and export student results to Excel.' },
];

export function PublicHomePage() {
  return (
    <main className="eg-home">
      <header className="eg-home-header">
        <a className="eg-home-brand" href="/" aria-label="ExamGuard home"><BrandLogo size="lg" /></a>
        <nav className="eg-home-nav" aria-label="Main navigation">
          <a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#portals">Login portals</a>
        </nav>
        <a className="eg-home-header-cta" href="#portals">Get started <ArrowRight size={16}/></a>
      </header>

      <section className="eg-hero">
        <div className="eg-hero-copy">
          <span className="eg-eyebrow"><Sparkles size={15}/> SMART EXAMINATION MANAGEMENT</span>
          <h1>Secure. Smart. <span>Fair.</span> Examinations.</h1>
          <p>One trusted platform to create, deliver, monitor, and manage examinations with confidence.</p>
          <div className="eg-hero-actions">
            <a className="eg-btn-primary" href="#portals">Access ExamGuard <ArrowRight size={17}/></a>
            <a className="eg-btn-secondary" href="#features">Explore features</a>
          </div>
          <div className="eg-hero-proof"><span><CheckCircle2 size={16}/> Teacher-supervised AI</span><span><CheckCircle2 size={16}/> Secure exam workflows</span></div>
        </div>
        <div className="eg-hero-visual">
          <img className="eg-hero-photo" src="https://primushybrid.org/prim49.JPG" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "https://www.bluecrestschools.org/advert/edusolutions_161536706883a92d07613580b000667a0a5b09369b.jpg"; }} alt="Students seated at desktop computers in a school computer laboratory" fetchPriority="high" />
          <div className="eg-photo-label"><span className="eg-photo-label-icon"><ShieldCheck size={19}/></span><span><b>Confidence in every exam</b><small>Secure • Smart • Fair</small></span></div>
          <div className="eg-floating-stat"><span><Users size={17}/></span><div><b>Connected learning</b><small>Students and teachers</small></div></div>
        </div>
      </section>

      <section className="eg-trust-strip" aria-label="Platform capabilities">
        <div><ShieldCheck/><span><b>Secure by design</b><small>Responsible exam controls</small></span></div>
        <div><BrainCircuit/><span><b>AI-assisted</b><small>People remain in control</small></span></div>
        <div><GraduationCap/><span><b>Built for education</b><small>School-focused workflows</small></span></div>
      </section>

      <section className="eg-section eg-portals" id="portals">
        <div className="eg-section-heading"><span className="eg-eyebrow">GET STARTED</span><h2>Choose your ExamGuard portal</h2><p>Sign in through the workspace that matches your role.</p></div>
        <div className="eg-portal-grid">
          {portals.map(({title,description,href,icon:Icon}) => <a className="eg-portal-card" href={href} key={title}><span className="eg-portal-icon"><Icon size={23}/></span><span className="eg-portal-text"><b>{title}</b><small>{description}</small></span><span className="eg-portal-arrow"><ArrowRight size={18}/></span></a>)}
        </div>
        <a className="eg-it-link" href="/it-teacher"><MonitorCog size={16}/> IT Teacher login <ArrowRight size={15}/></a>
      </section>

      <section className="eg-section eg-features" id="features">
        <div className="eg-section-heading"><span className="eg-eyebrow">ONE CONNECTED PLATFORM</span><h2>Everything needed for a better examination experience</h2><p>Tools that help institutions run organized exams while keeping teachers in charge of important decisions.</p></div>
        <div className="eg-feature-grid">{features.map(({icon:Icon,title,text}) => <article className="eg-feature-card" key={title}><span className="eg-feature-icon"><Icon size={22}/></span><h3>{title}</h3><p>{text}</p></article>)}</div>
      </section>

      <section className="eg-how" id="how-it-works">
        <div className="eg-how-photo"><img src="https://www.dandc.eu/sites/default/files/article_images/sw-drake-web-digital-childhood-736425.jpg" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "https://thumbor.novaescola.org.br/HCBLAoElKzPTm4f1wjaBWFks8c4%3D/nova-escola-producao.s3.amazonaws.com/WFfgEZ8St7UjZYaqSbnFFpr5zYfUf5g27TU558YR4gtn3UShghXnbmjMj25R/professora-e-alunos-com-computador.jpg"; }} alt="Teacher guiding learners as they use computers in a classroom" loading="lazy"/></div>
        <div className="eg-how-copy"><span className="eg-eyebrow">A CLEARER WAY TO EXAMINE</span><h2>Technology that supports teachers and students.</h2><p>ExamGuard brings examination preparation, secure delivery, identity review, marking, and reporting into one connected workflow.</p><ul><li><CheckCircle2/> Teachers review important AI-assisted decisions.</li><li><CheckCircle2/> Students access exams through their assigned accounts.</li><li><CheckCircle2/> Institutions get clearer examination oversight.</li></ul><a className="eg-btn-primary" href="#portals">Enter your portal <ArrowRight size={17}/></a></div>
      </section>

      <footer className="eg-home-footer"><div><BrandLogo size="sm"/><p>Secure. Smart. Fair. Examinations.</p></div><div className="eg-footer-links"><a href="#features">Features</a><a href="#portals">Login portals</a><a href="mailto:support@examguard.rw">Help &amp; Support</a></div><small>© {new Date().getFullYear()} ExamGuard. All rights reserved. Photography: Primus Hybrid School and D+C.</small></footer>
    </main>
  );
}
