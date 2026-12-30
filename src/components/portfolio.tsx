"use client";

import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, ChevronDown, Download, Github, Layers3, Linkedin, Moon, Shield, Sun } from "lucide-react";
import Image from "next/image";
import { useTheme } from "next-themes";
import { useEffect, useState, type ReactNode } from "react";
import { bugBounty, credentials, education, jobs, profile, projects, sections, skills, type Section } from "@/data/portfolio";
import PortfolioContact from "./portfolio-contact";
import { record, scheduleVisit } from "./portfolio-events";
import Topology from "./topology";

function SectionHeading({ title, caption }: { title: string; caption: string }) {
  return <header className="section-heading"><p className="eyebrow">{caption}</p><h2>{title}</h2></header>;
}

function SectionLink({ to, children, primary = false }: { to: Section; children: ReactNode; primary?: boolean }) {
  return <a className={`pill ${primary ? "primary" : ""}`} href={`#${to}`} onClick={() => record("navigation", to)}>{children}<ArrowDownRight size={17} aria-hidden="true" /></a>;
}

function SocialLinks({ section }: { section: "inicio" | "contacto" }) {
  return <div className="socials">
    {([["linkedin", "LinkedIn", Linkedin], ["github", "GitHub", Github]] as const).map(([id, name, Icon]) => (
      <a key={id} href={profile[id]} target="_blank" rel="noopener noreferrer" onClick={() => record("external", section, id)}><Icon size={17} aria-hidden="true" /> {name} <ArrowUpRight size={15} aria-hidden="true" /></a>
    ))}
  </div>;
}

function CvDownload() {
  const [language, setLanguage] = useState<"es" | "en">("es");
  return <div className="cv-download">
    <div className="cv-languages" role="group" aria-label="Idioma del CV">
      {([["es", "Español"], ["en", "English"]] as const).map(([id, label]) => (
        <button key={id} type="button" lang={id} aria-pressed={language === id}
          className={language === id ? "pill primary" : "pill"} onClick={() => setLanguage(id)}>{label}</button>
      ))}
    </div>
    <a className="pill" href={`/assets/cv/${language}/Javier_Palacios_CV.pdf`} download="Javier_Palacios_CV.pdf">
      Descargar CV <Download size={17} aria-hidden="true" />
    </a>
  </div>;
}

function ProjectMark({ mark }: { mark: (typeof projects)[number]["mark"] }) {
  return <svg viewBox="0 0 196 112" fill="none" stroke="currentColor" strokeWidth="1.1" aria-hidden="true">
    {mark === "gate" ? <><path d="M18 45h56m-56 22h56m48-22h56m-56 22h56M87 31l11-6 11 6v28c0 12-11 20-11 20s-11-8-11-20Z"/><circle cx="98" cy="53" r="34"/><circle cx="98" cy="53" r="43" strokeDasharray="2 5"/></>
      : mark === "office" ? <><path d="m57 57 41-24 41 24-41 24Zm0 0v19l41 23 41-23V57m-41 24v18M98 33V14m-41 43L27 40m112 17 30-17M27 40v20m142-20v20"/><circle cx="98" cy="13" r="4"/><circle cx="27" cy="65" r="4"/><circle cx="169" cy="65" r="4"/></>
      : <><path d="M56 19h36l12 12h36v62H56Zm12 25h60v36H68Z"/><path d="m76 70 15-15 10 13 18-13"/><circle cx="91" cy="55" r="3"/><circle cx="119" cy="55" r="3"/><path strokeDasharray="2 5" d="M24 33h22m-22 46h22m104-46h22m-22 46h22"/></>}
  </svg>;
}

function ProjectCards() {
  return <div className="projects-list">{projects.map(project => (
    <article className="project-card" id={project.id} key={project.id}>
      <div className={`project-mark ${project.mark}`}><ProjectMark mark={project.mark} /></div>
      <div className="project-intro"><p className="eyebrow">{project.category}</p><h3>{project.name}</h3><p>{project.summary}</p></div>
      <details onToggle={(event) => { if (event.currentTarget.open) record("project", "proyectos", project.id); }}>
        <summary><span>Explorar ficha <span className="sr-only">de {project.name}</span></span><ChevronDown size={17} aria-hidden="true" /></summary>
        <div className="project-detail">
          <p className="project-state">{project.status}</p>
          <h4>Problema</h4><p>{project.problem}</p>
          <h4>Implementación</h4><p>{project.implementation}</p>
          <h4>Contribución</h4><p>{project.contribution}</p>
          <ol className="project-flow" aria-label="Flujo de funcionamiento">{project.flow.map((step) => <li key={step}>{step}</li>)}</ol>
          <ul className="tags" aria-label="Tecnologías">{project.stack.map((item) => <li key={item}>{item}</li>)}</ul>
          <figure className="project-preview">
            <a href={project.image.src} target="_blank" rel="noopener" onClick={() => record("project", "proyectos", project.id)} aria-label={`Ampliar captura de ${project.name} (nueva pestaña)`}>
              <Image src={project.image.src} alt={project.image.alt} width={project.image.width} height={project.image.height} unoptimized />
            </a>
            <figcaption>{project.image.caption}</figcaption>
          </figure>
          <a className="text-link" href={project.href} target="_blank" rel="noopener noreferrer" onClick={() => record("external", "proyectos", project.id)}>Consultar código <ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
      </details>
    </article>
  ))}</div>;
}

function SkillsExplorer() {
  const [selected, setSelected] = useState(0);
  const skill = skills[selected];
  return <div className="skill-console">
    <div className="skill-choices" role="group" aria-label="Áreas técnicas">
      {skills.map(({ id, title }, index) => <button key={id} type="button" aria-pressed={selected === index} aria-controls="skill-description" onClick={() => {
        setSelected(index);
        record("action", "habilidades", id);
      }}><span>{title}</span><ArrowRight size={16} aria-hidden="true" /></button>)}
    </div>
    <div className="skill-description" id="skill-description" aria-live="polite">
      <h3>{skill.title}</h3><p>{skill.description}</p>
      <ul className="tags">{skill.tags.map((tag) => <li key={tag}>{tag}</li>)}</ul>
      <p className="skill-proof">{skill.proof}</p>
      <a className="text-link" href={skill.href} onClick={() => record("navigation", skill.href === "#credenciales" ? "experiencia" : "proyectos")}>
        {skill.href === "#credenciales" ? "Ver certificaciones" : "Ver proyectos relacionados"} <ArrowDownRight size={15} aria-hidden="true" />
      </a>
    </div>
  </div>;
}

function useActiveSection() {
  const [active, setActive] = useState<Section>("inicio");
  useEffect(() => {
    const nodes = sections.flatMap(({ id }) => {
      const node = document.getElementById(id);
      return node ? [{ id, node }] : [];
    });
    let last: Section | undefined;
    let frame = 0;
    let dwell = 0;
    let readingLine = 0;
    function resize() {
      readingLine = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 32;
      schedule();
    }
    function update() {
      frame = 0;
      let id: Section = "inicio";
      for (const entry of nodes) {
        if (entry.node.getBoundingClientRect().top > readingLine) break;
        id = entry.id;
      }
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 3) {
        // Several anchors can share the last scroll position on a tall viewport.
        // Keep the requested destination if it is visible but could not align.
        const destination = nodes.find(({ id }) => location.hash === `#${id}`);
        const top = destination?.node.getBoundingClientRect().top;
        id = destination && top !== undefined && top >= 0 && top < window.innerHeight - 80
          ? destination.id : "contacto";
      }
      if (id === last) return;
      last = id;
      setActive(id);
      clearTimeout(dwell);
      dwell = window.setTimeout(() => { if (!document.hidden) record("section", id); }, 400);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    resize();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", resize);
    window.addEventListener("hashchange", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", resize);
      window.removeEventListener("hashchange", schedule);
      cancelAnimationFrame(frame);
      clearTimeout(dwell);
    };
  }, []);
  return active;
}

export default function Portfolio({ contactEnabled }: { contactEnabled: boolean }) {
  useEffect(scheduleVisit, []);
  const active = useActiveSection();
  const { resolvedTheme, setTheme } = useTheme();
  return <>
    <a className="skip-link" href="#contenido">Saltar al contenido</a>
    <header className="masthead">
      <div className="site-shell masthead-inner">
        <a href="#inicio" className="wordmark" onClick={() => record("navigation", "inicio")}><Layers3 size={23} aria-hidden="true" /><span>JAVIER<span className="brand-last"> / PALACIOS</span></span></a>
        <div className="masthead-controls">
          <a href="#proyectos" onClick={() => record("navigation", "proyectos")}>Proyectos</a>
          <a href="#contacto" onClick={() => record("navigation", "contacto")}>Contacto</a>
          <button type="button" className="theme-switch" aria-label="Cambiar tema claro u oscuro" onClick={() => {
            const dark = resolvedTheme !== "dark";
            setTheme(dark ? "dark" : "light");
            record("theme", active, dark ? "oscuro" : "claro");
          }}><Sun className="theme-sun" size={17} aria-hidden="true" /><Moon className="theme-moon" size={17} aria-hidden="true" /></button>
        </div>
      </div>
    </header>
    <div className="site-shell site-grid" id="contenido" tabIndex={-1}>
      <Topology active={active} />
      <noscript><nav className="topology-fallback" aria-label="Secciones">{sections.map(section => <a key={section.id} href={`#${section.id}`}>{section.label}</a>)}</nav></noscript>
      <main className="content-column">
        <section id="inicio" tabIndex={-1} className="hero">
          <h1>Javier<br />Palacios<br /><em>Botejara<span>.</span></em></h1>
          <p className="hero-role">Seguridad ofensiva e investigación</p>
          <p className="hero-description">{profile.introduction}</p>
          <div className="hero-actions"><SectionLink to="proyectos" primary>Ver proyectos</SectionLink><SectionLink to="perfil">Conocer el perfil</SectionLink></div>
          <SocialLinks section="inicio" />
          <a className="hero-next" href="#perfil" onClick={() => record("navigation", "perfil")}><ArrowDown size={16} aria-hidden="true" /> SEGUIR EXPLORANDO</a>
        </section>
        <section id="perfil" tabIndex={-1} className="folio-section">
          <SectionHeading caption="Enfoque" title="Sobre mí" />
          {profile.about.map((paragraph, index) => <p key={paragraph} className={index === 0 ? "lead" : undefined}>{paragraph}</p>)}
        </section>
        <section id="habilidades" tabIndex={-1} className="folio-section">
          <SectionHeading caption="Capacidades" title="Habilidades" />
          <SkillsExplorer />
        </section>
        <section id="experiencia" tabIndex={-1} className="folio-section">
          <SectionHeading caption="Trayectoria" title="Experiencia" />
          <p className="lead">Ingeniería de software, investigación independiente y práctica ofensiva en laboratorio.</p>
          <div className="experience-list">
            <article id="bug-bounty"><span>Investigación independiente ({bugBounty.period.toLowerCase()})</span><h3>Bug bounty en HackerOne</h3><p>{bugBounty.description}</p><p>{bugBounty.method}</p></article>
            {jobs.map(job => <article key={job.organization}><span>{job.period}</span><h3>{job.role} en {job.organization}</h3><p>{job.description}</p></article>)}
            <article><span>Laboratorios desde septiembre de 2024</span><h3>Evaluación ofensiva en entornos controlados</h3><p>Practico reconocimiento, enumeración, revisión de permisos y validación de hallazgos en redes, Active Directory y sistemas Linux y Windows. Distingo la práctica en laboratorio del trabajo para clientes.</p>
              <div className="socials">{([["hackthebox", "Hack The Box"], ["tryhackme", "TryHackMe"]] as const).map(([id, label]) => <a key={id} href={profile[id]} target="_blank" rel="noopener noreferrer" onClick={() => record("external", "experiencia", id)}>{label} <ArrowUpRight size={15} aria-hidden="true" /></a>)}</div>
            </article>
          </div>
          <h3 id="credenciales" tabIndex={-1} className="credential-heading">Certificaciones</h3>
          <ul className="credentials">{credentials.map(({ name, issuer, date, links }) => <li key={name}><strong><span className="credential-links">{links.map(({ name, href },i) => <a key={href} href={href} target="_blank" rel="noopener noreferrer" onClick={() => record("external", "experiencia", "credenciales")}>{i > 0 ? ' / ':''}{name} <ArrowUpRight size={13} aria-hidden="true" /></a>)}</span></strong><span className="issuer-container">{issuer} | <span className="credential-date">{date}</span></span></li>)}</ul>
          <h3 className="credential-heading">Formación</h3>
          <ul className="education">{education.map(([title, organization, period]) => <li key={title}><strong>{title}</strong><span>{organization} ({period})</span></li>)}</ul>
          <p>Español y catalán nativos. Inglés C1 (Aptis ESOL).</p>
        </section>
        <section id="proyectos" tabIndex={-1} className="folio-section"><SectionHeading caption="Código e investigación" title="Proyectos" /><ProjectCards /></section>
        <section id="contacto" tabIndex={-1} className="folio-section contact-section">
          <SectionHeading caption="Contacto profesional" title="Hablemos" />
          <p className="lead">Si buscas un perfil técnico especializado en seguridad ofensiva, estaré encantado de conocerte.</p>
          <SocialLinks section="contacto" />
          <CvDownload />
          <PortfolioContact enabled={contactEnabled} track={(target) => record("contact", "contacto", target)} />
        </section>
      </main>
    </div>
    <footer className="site-footer"><p className="site-shell">© 2026 Javier Palacios. All rights reserved.</p></footer>
  </>;
}
