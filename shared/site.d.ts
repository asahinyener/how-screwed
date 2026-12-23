export interface Endorsement { name: string; role: string; affiliation: string; field: 'climate' | 'geo' | 'web' | 'design'; quote: string; reviewed: string; date: string; url?: string }
export const SITE: { email: string; repo: string; license: string; endorsements: Endorsement[] };
