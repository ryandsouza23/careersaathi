import type { ReactNode } from 'react';
import { ArrowRight, CircleHelp, Compass, Lightbulb, ListChecks, MessagesSquare, RefreshCw } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/badge';
import { SourceBadge } from '@/components/shared/SourceBadge';
import type { SessionSummary } from '@/types/session';

function ListBlock({ items, icon, empty }: { items: string[]; icon: ReactNode; empty: string }) {
  if (!items.length) return <p className="text-sm text-ink-muted">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2.5 text-[15px] leading-relaxed">
          <span className="mt-1 shrink-0 text-teal-600 [&_svg]:size-4">{icon}</span>
          {t}
        </li>
      ))}
    </ul>
  );
}

/** Structured post-call summary. `audience` controls which sections are shown. */
export function SessionSummaryView({
  summary,
  audience,
}: {
  summary: SessionSummary;
  audience: 'student' | 'institution';
}) {
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          icon={<MessagesSquare />}
          title="What you talked about"
          description={audience === 'institution' ? 'Summary shared with the institution' : undefined}
          action={<SourceBadge source="ai_generated" />}
        />
        <CardBody className="space-y-4">
          <p className="text-[16px] leading-relaxed text-ink">{summary.sessionSummary || 'No summary text was generated.'}</p>
          {summary.topicsDiscussed.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {summary.topicsDiscussed.map((t) => (
                <Chip key={t}>{t}</Chip>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader icon={<Compass />} title="Pathways explored" description="Possibilities discussed — not decisions." />
          <CardBody>
            <ListBlock items={summary.careerPathsExplored} icon={<Compass />} empty="No specific pathways were discussed." />
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={<ListChecks />} title="Next steps" />
          <CardBody>
            <ListBlock items={summary.nextSteps} icon={<ArrowRight />} empty="No next steps were suggested." />
          </CardBody>
        </Card>
        {audience === 'student' && (
          <Card>
            <CardHeader icon={<Lightbulb />} title="What CareerSaathi noticed" description="Interpretations — tell us if any are wrong." action={<SourceBadge source="exploratory_inference" />} />
            <CardBody>
              <ListBlock items={summary.studentInsights} icon={<Lightbulb />} empty="Nothing noted this time." />
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader icon={<CircleHelp />} title="Questions to explore next" />
          <CardBody>
            <ListBlock items={summary.openQuestions} icon={<CircleHelp />} empty="No open questions." />
          </CardBody>
        </Card>
        {audience === 'student' && summary.changesToProfile.length > 0 && (
          <Card className="lg:col-span-2">
            <CardHeader icon={<RefreshCw />} title="Changes to your profile" description="Your interests can change — that's normal." />
            <CardBody>
              <ListBlock items={summary.changesToProfile} icon={<RefreshCw />} empty="" />
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
