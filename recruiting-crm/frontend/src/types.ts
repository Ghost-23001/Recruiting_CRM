export const stages = ["applied", "screening", "interview", "offer", "hired", "rejected"] as const;
export type Stage = (typeof stages)[number];
export type Role = "admin" | "recruiter" | "viewer";

export interface User {
  id: number;
  username: string;
  role: Role;
  created_at: string;
}

export interface Candidate {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  job_title: string;
  company: string;
  location: string;
  notes: string;
  stage: Stage;
  created_at: string;
  updated_at: string;
}

export interface Reminder {
  id: number;
  candidate_id: number;
  note: string;
  due_at: string;
  completed: boolean;
  created_by: number;
  created_at: string;
}

export interface AuditEvent {
  id: number;
  actor_id: number;
  action: string;
  entity_type: string;
  entity_id: number;
  details: Record<string, unknown>;
  created_at: string;
}

export interface CandidateFields {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  job_title: string;
  company: string;
  location: string;
  notes: string;
  stage: Stage;
}
