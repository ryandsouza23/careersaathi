/**
 * Broad, stable career families used to keep the agent's exploration wide. Deliberately contains
 * no fees, salaries, cut-offs or dates: those must come from official sources.
 */
export const CAREER_FAMILIES = [
  'Science and research (life sciences, physics, chemistry, environmental science)',
  'Health and care (medicine, nursing, pharmacy, physiotherapy, psychology, nutrition, public health)',
  'Engineering and technology (software, data, electronics, civil, mechanical, biotechnology, AI)',
  'Design and creative arts (graphic, product, fashion, animation, illustration, architecture)',
  'Performing arts and media (music, theatre, film, journalism, content creation, sound engineering)',
  'Business, commerce and finance (entrepreneurship, accounting, marketing, economics, management)',
  'Law, governance and public service (law, civil services, policy, social work, defence services)',
  'Education and communication (teaching, science communication, writing, translation, languages)',
  'Sports and fitness (athlete, coaching, sports science, physiotherapy, sports management)',
  'Vocational and skilled trades (hospitality, culinary arts, aviation, electrical, automotive, beauty)',
  'Agriculture, environment and sustainability (agri-science, forestry, renewable energy, conservation)',
  'Emerging fields (game design, UX research, climate tech, bioinformatics, drone technology)',
] as const;

/** Official places students can verify current requirements (names only; no claims about content). */
export const OFFICIAL_SOURCE_HINTS = [
  'National Testing Agency (nta.ac.in) for national entrance exams',
  'The official website of each university or institute',
  'University Grants Commission (ugc.gov.in) for recognised universities',
  'AICTE (aicte-india.org) for technical education',
  'National Medical Commission (nmc.org.in) for medical education',
  'Your school board (e.g. CBSE, CISCE or the state board) for subject combinations',
  'National Career Service portal (ncs.gov.in)',
] as const;
