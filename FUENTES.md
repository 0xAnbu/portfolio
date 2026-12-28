# Fuentes del portafolio de Javier Palacios Botejara

Consulta: 27 de diciembre de 2026. Se distingue entre perfil propio, credencial de emisor, evidencia de un repositorio y empleo acreditado.

## Identidad, trayectoria e indexación

- El [perfil de GitHub 0xAnbu](https://github.com/0xAnbu) se presenta como Javier Palacios, con foco en ciberseguridad ofensiva, pentesting y red team, y enlaza al [LinkedIn exacto](https://www.linkedin.com/in/javierpalaciosbotejara/). El perfil describe práctica en laboratorios, redes e infraestructura, documentación de hallazgos, scripting y análisis asistido por IA con validación manual. Es una declaración propia, no un historial laboral.
- LinkedIn devolvió HTTP 999 al intentar abrir el perfil exacto. Los resultados públicos de búsqueda enlazan a ese perfil desde listados de perfiles relacionados y devuelven credenciales nominales, pero no mostraron su historial laboral. Perfiles como `/in/javierpalacios`, `/in/javier-palacios-8b4847a6` y `/in/javier-palacios` tienen identificadores distintos: no atribuir a Javier sus cargos ni empresas.
- Revisión posterior con los documentos locales `CV.md` y `LINKEDIN.md`, no distribuidos: se incorporaron los tres puestos de ingeniería de software, formación, idiomas y la práctica independiente en programas públicos de HackerOne. No se incluyeron correo, analítica privada de LinkedIn ni enlaces de edición.
- La investigación inicial no encontró un CV público atribuible. La revisión actual parte del CV local aportado al proyecto, no del PDF ajeno de la plantilla ni de un repositorio de apuntes como prueba de graduación.

**Texto aprovechable:** «Portafolio de ciberseguridad ofensiva centrado en pruebas de penetración, seguridad de redes e identidades y práctica de red team en entornos autorizados. Documento hallazgos a partir de evidencias y desarrollo herramientas para reducir tareas repetitivas sin sustituir la validación manual».

### Discrepancias para revisión del titular

- **knowmad mood**: LinkedIn presenta dos entradas simultáneas (febrero y octubre de 2025) con títulos distintos. El CV indica 2025 sin mes. Se presenta una experiencia desde 2025 con las responsabilidades compartidas.
- **Ontruck**: el CV dice más de dos aplicaciones; LinkedIn, más de cuatro. Se conserva el liderazgo de aplicaciones sin fijar una cifra.
- **AI-Gate**: la ficha previa describe el prototipo Linux. LinkedIn también menciona integración Windows mediante WFP. Se conserva el alcance documentado en la ficha; confirmar el alcance de Windows que se quiere anunciar.
- **HackerOne**: LinkedIn lo presenta como actividad independiente desde enero de 2026; no figura como puesto en el CV. Se enlaza al directorio oficial, no a un perfil personal sin URL confirmada. No se atribuyen recompensas, informes aceptados ni empleo en la plataforma.

## Credenciales

| Credencial | Emisor | Fecha | Evidencia |
| --- | --- | --- | --- |
| CCNA — Cisco Certified Network Associate | Cisco | Diciembre de 2026 | [Insignia en Credly](https://www.credly.com/badges/abd98dfb-826f-4db1-8bcf-472327102cf0), CV local y publicación nominal en la copia de LinkedIn. |
| OSCP — OffSec Certified Professional | OffSec | 3 de septiembre de 2026 | [Ficha](https://credentials.offsec.com/a7d351cd-f38d-4e28-aa1d-013850c3b7c5) · [cartera del emisor](https://credentials.offsec.com/profile/javier559881/wallet) |
| OSCP+ — OffSec Certified Professional+ | OffSec | 3 de septiembre de 2026 | [Ficha](https://credentials.offsec.com/9e4cca4c-3426-4da3-99b5-674600ec3a56) · [cartera del emisor](https://credentials.offsec.com/profile/javier559881/wallet). Misma fecha que OSCP; no presentar como dos exámenes. |
| CRTO — Red Team Operator | Zero-Point Security | 4 de septiembre de 2026 | [Ficha nominal del emisor](https://certs.zeropointsecurity.co.uk/26613082-585a-46cd-b821-4a7aa3254a70) |
| CRTP — Certified Red Team Professional | Altered Security | 22 de febrero de 2026 | [Ficha](https://www.credential.net/994958d6-fe86-4b5c-a3c1-2332db6ece4a) · [cartera](https://credentials.offsec.com/profile/javier559881/wallet) |
| CARTP — Certified by Altered Security Red Team Professional for Azure | Altered Security | 11 de julio de 2026 | [Ficha nominal](https://www.credential.net/793a3d9c-a80b-47f7-9496-9720bdc8f8a1) · [cartera](https://credentials.offsec.com/profile/javier559881/wallet) |
| PT1 — Junior Penetration Tester | TryHackMe | 15 de diciembre de 2025 | [Certificado nominal del emisor (PDF)](https://assets.tryhackme.com/certification-certificate/693d0083610a20b6792b9f60.pdf) |

## Proyectos: selección y descripciones

[Inventario oficial de GitHub](https://api.github.com/users/0xAnbu/repos?per_page=100). La pertenencia a la cuenta no demuestra autoría exclusiva, uso por clientes ni madurez de producción. Separar forks, laboratorios, propuestas y software con implementación pública.

| Candidato | Texto profesional sugerido | Evidencia y límites |
| --- | --- | --- |
| **AI-Gate** | «Prototipo defensivo para Linux que combina señales de red, clasificación supervisada y políticas explícitas para supervisar el tráfico asociado a aplicaciones y agentes de IA». | [README y árbol](https://github.com/0xAnbu/AI-Gate), [estado y validación](https://github.com/0xAnbu/AI-Gate/blob/main/docs/PROJECT_STATUS.md). Código Python, consola React/TypeScript, configuración, pruebas y documentación. No es un detector universal ni acredita compatibilidad Windows o disponibilidad para producción. |
| **AgentOffice** | «Espacio compartido para coordinar agentes de programación distribuidos mediante tareas, mensajería y recuperación de asignaciones, con vistas de tablero, chat y oficina 3D». | [README y árbol](https://github.com/0xAnbu/AgentOffice), [visión general](https://github.com/0xAnbu/AgentOffice/blob/main/docs/OVERVIEW.md). Repositorio Python con componentes `agentlink`, administración, pruebas y documentación; incluye una base `upstream`. No atribuir todo el software original ni prometer disponibilidad comercial. |
| **EnterpriseAtlas** | «Diseño preliminar de una plataforma local de inteligencia de fuentes abiertas sobre organizaciones, con énfasis en trazabilidad de evidencias». | [Árbol público](https://github.com/0xAnbu/EnterpriseAtlas/tree/main/docs/prompts) con especificaciones, sin aplicación visible. Mostrar solo como concepto, no como herramienta funcional. |
| **IdentityAtlas** | «Diseño preliminar para normalizar información de fuentes abiertas, conservar su procedencia y representar relaciones entre entidades». | [Árbol público](https://github.com/0xAnbu/IdentityAtlas/tree/main/docs/prompts) con especificaciones, sin aplicación visible. Mostrar solo como concepto. |
| **ZAPProject** | «Ejercicio de integración de controles de seguridad web en automatización continua». | [Árbol público](https://github.com/0xAnbu/ZAPProject); README sin descripción sustantiva y un flujo de GitHub Actions. Candidato secundario; no afirmar cobertura, resultados o uso real. |
| **Inspector-G Lite** | Aplicación local para organizar expedientes, conservar evidencias y generar informes. | [Repositorio](https://github.com/0xAnbu/Inspector-G-Lite) · [arquitectura](https://github.com/0xAnbu/Inspector-G-Lite/blob/main/docs/ARCHITECTURE.md) · [actividad pública](https://github.com/0xAnbu/Inspector-G-Lite/commits/main). |

No apareció un repositorio atribuible a `Winnie` o `HoneyGrid` en el inventario público de la cuenta.

**Selección publicada:** AI-Gate, AgentOffice e Inspector-G Lite. Capturas de sus propios repositorios: [consola de AI-Gate con datos sintéticos](https://github.com/0xAnbu/AI-Gate/blob/main/docs/evidence/e8/19-trafico-1024x768.webp), [demostración de AgentOffice](https://github.com/0xAnbu/AgentOffice/blob/main/docs/evidence/visual/edificio.png) e [informe de un expediente de prueba](https://github.com/0xAnbu/Inspector-G-Lite/blob/main/docs/img/Screenshot%20from%202026-12-05%2016-36-41.png). Contribuciones acreditadas por las integraciones públicas de [AI-Gate](https://github.com/0xAnbu/AI-Gate/pull/37) y [AgentOffice](https://github.com/0xAnbu/AgentOffice/pulls?q=is%3Apr+is%3Amerged) y los commits de Inspector-G Lite enlazados arriba. No se incluyen apuntes de clase ni se afirma autoría exclusiva.
