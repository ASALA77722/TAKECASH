export type Provider = {
  id: string;
  name: string;
  description: string;
  focus: string;
  status: 'priority-review' | 'review';
  label: string;
  initials: string;
};

// Deliberately empty: no advertising partner is authorized or connected.
export const providers: Provider[] = [];
