import { useEffect, useState } from 'react';
import { ArrowRight, BrainCircuit, ClipboardCheck, GraduationCap, ScanFace, ShieldCheck, Users, BookOpenCheck, Laptop, FileSpreadsheet, School, Sparkles, Menu, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

const platformFeatures = [
  { icon: BrainCircuit, title: 'AI-assisted exam creation', text: 'Prepare structured examinations with teacher review and control.' },
  { icon: ShieldCheck, title: 'Secure online examinations', text: 'Timed exam sessions, controlled access, and automatic submission.' },
  { icon: ScanFace, title: 'Identity verification', text: 'Compare student identity photos and send uncertain matches to teachers.' },
  { icon: ClipboardCheck, title: 'Marking and results', text: 'Support marking workflows and export student results to Excel.' },
];

const examWorkflows = [
  { icon: BookOpenCheck, title: 'Exam preparation', text: 'Teachers create, review, and organize assessments in one workspace.', tone: 'sc_one' },
  { icon: Laptop, title: 'Digital exam delivery', text: 'Students take assigned examinations through their own accounts.', tone: 'st_one' },
  { icon: ScanFace, title: 'AI-assisted supervision', text: 'Proctoring signals help teachers review unusual exam activity.', tone: 'st_two' },
  { icon: FileSpreadsheet, title: 'Results and reporting', text: 'Keep results organized and export marks for school records.', tone: 'st_three' },
];

const accessAreas = [
  { icon: School, title: 'Institution', description: 'Manage your school, staff, and examination activity.', href: '/institution-login' },
  { icon: GraduationCap, title: 'Teacher', description: 'Create exams, review identity checks, and manage marks.', href: '/teacher-login' },
  { icon: Laptop, title: 'IT Teacher', description: 'Manage student accounts, staff, and school technology.', href: '/it-teacher-login' },
  { icon: Users, title: 'Student', description: 'Access assigned examinations and view your activity.', href: '/student/login' },
];

export function PublicHomePage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-purdue-reveal]'));
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      elements.forEach(element => element.classList.add('purdue-visible'));
      return;
    }
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('purdue-visible');
        observer.unobserve(entry.target);
      }
    }), { threshold: 0.12 });
    elements.forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <main className="eg-purdue-home">
      <div className="top_header_banner">
        <div id="navigation" className="site-navigation">
          <div className="container nav-inner">
            <a className="site-logo" href="/" aria-label="ExamGuard home"><BrandLogo size="lg" /></a>
            <button
              type="button"
              className="mobile-menu-toggle"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="main-menu"
              onClick={() => setMobileMenuOpen(open => !open)}
            >
              {mobileMenuOpen ? <X size={23} /> : <Menu size={23} />}
            </button>
            <nav id="main-menu" className={mobileMenuOpen ? 'is-open' : ''} aria-label="Main navigation">
              <ul>
                <li><a href="#home" onClick={() => setMobileMenuOpen(false)}>Home</a></li>
                <li><a href="#about" onClick={() => setMobileMenuOpen(false)}>About</a></li>
                <li><a href="#features" onClick={() => setMobileMenuOpen(false)}>Features</a></li>
                <li><a href="#workflows" onClick={() => setMobileMenuOpen(false)}>How it works</a></li>
                <li><a href="#access" onClick={() => setMobileMenuOpen(false)}>Portals</a></li>
                <li className="mobile-menu-cta"><a href="/portals" onClick={() => setMobileMenuOpen(false)}>Get started <ArrowRight size={16} /></a></li>
              </ul>
            </nav>
            <a className="header-btn" href="/portals">Get started <ArrowRight size={16} /></a>
          </div>
        </div>
      </div>

      <section id="home" className="home_bg">
        <div className="container">
          <div className="row">
            <div className="col-lg-6 col-12">
              <div className="home_content" data-purdue-reveal>
                <span className="eyebrow"><Sparkles size={15} style={{display:'inline',verticalAlign:'middle'}} /> SMART EXAMINATION MANAGEMENT</span>
                <h1>Secure. Smart. <span>Fair.</span> Examinations.</h1>
                <p>One trusted platform to create, deliver, monitor, and manage examinations with confidence.</p>
                <div className="home_btn">
                  <a className="cta" href="/instution-registration"><span>Register your school</span><ArrowRight size={17} /></a>
                  <a className="cta cta-outline" href="#features"><span>Explore features</span></a>
                </div>
              </div>
            </div>
            <div className="col-lg-6 col-12">
              <div className="home_me_img" data-purdue-reveal>
                <img src="/eg-assets/students-computer-exam.jpg" alt="Students at Kagugu Primary School in Kigali using classroom laptops" fetchPriority="high" decoding="async" onError={event => { const image = event.currentTarget; image.onerror = null; image.src = '/eg-assets/students-computer-exam-desktop.svg'; }} />
                <div className="home_ps"><b>Teacher-supervised AI</b><span>People remain in control</span></div>
                <div className="home_ps2"><b>Secure exam sessions</b><span>Structured digital assessments</span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="count_area">
        <div className="container"><div className="row">
          <div className="col-lg-3 col-sm-6 col-12"><div className="single-counter"><strong><ShieldCheck size={18} /> Secure by design</strong><p>Exam-focused access controls</p></div></div>
          <div className="col-lg-3 col-sm-6 col-12"><div className="single-counter"><strong><BrainCircuit size={18} /> AI-assisted</strong><p>Teacher-reviewed decisions</p></div></div>
          <div className="col-lg-3 col-sm-6 col-12"><div className="single-counter"><strong><GraduationCap size={18} /> School-focused</strong><p>Workflows for education teams</p></div></div>
          <div className="col-lg-3 col-sm-6 col-12"><div className="single-counter"><strong><FileSpreadsheet size={18} /> Clear reporting</strong><p>Organized student results</p></div></div>
        </div></div>
      </section>

      <section id="about" className="ab_one section-padding">
        <div className="container"><div className="row">
          <div className="col-lg-6 col-12" data-purdue-reveal>
            <div className="ab_img">
              <img src="/eg-assets/teacher-computer-class.jpg" alt="Teacher supporting students using laptops in a classroom" loading="lazy" decoding="async" onError={event => { const image = event.currentTarget; image.onerror = null; image.src = '/eg-assets/teacher-computer-class-desktop.svg'; }} />
              <div className="wc_year"><b>One platform</b><span>For the exam journey</span></div>
            </div>
          </div>
          <div className="col-lg-6 col-12" data-purdue-reveal>
            <div className="ab_content">
              <h2>Examination management built around teachers and students.</h2>
              <p>ExamGuard brings examination preparation, secure delivery, identity review, marking, and reporting into one connected workflow.</p>
            </div>
            <div className="abmv"><span className="ab-icon"><ShieldCheck size={25}/></span><div><h4>Secure exam delivery</h4><p>Timed assessments and controlled student exam sessions.</p></div></div>
            <div className="abmv"><span className="ab-icon"><Users size={25}/></span><div><h4>People remain in control</h4><p>AI helps flag events while teachers review uncertain decisions.</p></div></div>
            <div className="abmv"><span className="ab-icon"><ClipboardCheck size={25}/></span><div><h4>Clear school oversight</h4><p>Organized examination activity, marks, and reporting.</p></div></div>
          </div>
        </div></div>
      </section>

      <section className="classroom-photo-strip" aria-label="ExamGuard in Rwanda classrooms">
        <div className="container">
          <div className="classroom-photo-copy">
            <span className="eyebrow">MADE FOR REAL CLASSROOMS</span>
            <h2>Digital examinations that fit the school environment.</h2>
            <p>ExamGuard supports teachers and students in familiar classroom settings, with people guiding every important decision.</p>
          </div>
          <div className="classroom-photo-grid">
            <figure><img src="/eg-assets/students-computer-exam.jpg" alt="Students using laptops during a classroom activity at Kagugu in Kigali" loading="lazy" decoding="async" /><figcaption>Students learning with classroom technology</figcaption></figure>
            <figure><img src="/eg-assets/teacher-computer-class.jpg" alt="Teacher and students using One Laptop per Child computers in a Rwandan school" loading="lazy" decoding="async" /><figcaption>Teachers supporting digital learning</figcaption></figure>
          </div>
        </div>
      </section>

      <section id="features" className="tp_feature section-padding">
        <div className="container">
          <div className="section-title"><h4>EXAMGUARD FEATURES</h4><h1>Tools for a better examination experience.</h1><p>Support the complete examination process while keeping teachers in charge of important decisions.</p></div>
          <div className="row">{platformFeatures.map(({icon:Icon,title,text},index) => <div className="col-lg-3 col-sm-6 col-12" key={title} data-purdue-reveal><article className={`single_tp ${index===1?'st_one':index===2?'st_two':index===3?'st_three':''}`}><h3>{title}</h3><Icon className="feature-icon" size={34}/><p>{text}</p></article></div>)}</div>
        </div>
      </section>

      <section id="workflows" className="topic_content_p2 section-padding">
        <div className="container">
          <div className="section-title"><h4>ONE CONNECTED WORKFLOW</h4><h1>From exam preparation to results.</h1><p>Purpose-built tools for each stage of school examinations.</p></div>
          <div className="row">{examWorkflows.map(({icon:Icon,title,text,tone}) => <div className="col-lg-3 col-sm-6 col-12" key={title} data-purdue-reveal><article className={`single_tca ${tone}`}><span className="category-icon"><Icon size={28}/></span><h2>{title}</h2><span>{text}</span></article></div>)}</div>
        </div>
      </section>

      <section className="marketing_content_area section-padding">
        <div className="container">
          <div className="section-title"><h4>WHY EXAMGUARD</h4><h1>Designed for trusted digital examinations.</h1><p>Connected tools help institutions organize exams without replacing human judgment.</p></div>
          <div className="row">
            <div className="col-lg-4 col-sm-6 col-12" data-purdue-reveal><article className="single_feature_one"><ShieldCheck className="sf_icon" size={42}/><h2>Responsible exam controls</h2><p>Structured sessions, timing, and exam security workflows.</p></article></div>
            <div className="col-lg-4 col-sm-6 col-12" data-purdue-reveal><article className="single_feature_one"><ScanFace className="sf_icon" size={42}/><h2>Teacher-reviewed AI</h2><p>Identity and proctoring signals support teacher review.</p></article></div>
            <div className="col-lg-4 col-sm-6 col-12" data-purdue-reveal><article className="single_feature_one"><FileSpreadsheet className="sf_icon" size={42}/><h2>Useful reporting</h2><p>Keep student marks organized and ready for export.</p></article></div>
          </div>
        </div>
      </section>

      <section id="access" className="insfreecourse section-padding">
        <div className="container">
          <div className="single_ins">
            <div><h4>EXAMGUARD ACCESS</h4><h1>One platform. The right workspace for every role.</h1><p>Sign in through the workspace that matches your role and access the tools assigned to you.</p><a className="cta" href="/portals">Choose your portal <ArrowRight size={17}/></a></div>
            <div className="single_ins_img"><img src="/eg-assets/teacher-computer-class.jpg" alt="Teacher and students working together in a digital classroom" loading="lazy" decoding="async" onError={event => { const image = event.currentTarget; image.onerror = null; image.src = '/eg-assets/teacher-computer-class-desktop.svg'; }} /></div>
          </div>
        </div>
      </section>

      <footer className="home-footer">
        <div className="container">
          <div className="row">
            <div className="col-lg-6 col-12"><BrandLogo size="sm"/><p>Secure. Smart. Fair. Examinations.</p></div>
            <div className="col-lg-6 col-12" style={{textAlign:'right'}}><a href="#features">Features</a>　<a href="#workflows">How it works</a>　<a href="mailto:support@examguard.rw">Help &amp; Support</a></div>
          </div>
          <div className="footer-bottom">© {new Date().getFullYear()} ExamGuard. All rights reserved. Photos: Brian Jordan / One Laptop per Child (CC BY 2.0); RudolfSimon (CC BY-SA 3.0). <a href="https://commons.wikimedia.org/wiki/File:Kagugu_Classroom_(4844912130).jpg" target="_blank" rel="noreferrer">Photo 1 source</a> · <a href="https://commons.wikimedia.org/wiki/File:OLPC_Laptops_at_school_in_Rwanda2.jpg" target="_blank" rel="noreferrer">Photo 2 source</a>.</div>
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
          <div className="row">{accessAreas.map(({icon:Icon,title,description,href}) => <div className="col-lg-3 col-sm-6 col-12" key={title}><a className="portal-card" href={href}><span><strong><Icon size={20} style={{display:'inline',verticalAlign:'middle',marginRight:9}}/>{title}</strong><small>{description}</small></span><ArrowRight size={20}/></a></div>)}</div>
        </div>
      </section>
      <footer className="home-footer"><div className="container"><BrandLogo size="sm"/><div className="footer-bottom">© {new Date().getFullYear()} ExamGuard. All rights reserved.</div></div></footer>
    </main>
  );
}
