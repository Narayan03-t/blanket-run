import { ArrowLeft, Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, EmptyState } from '../components/ui/index.js';

export function NotFoundPage() {
  return (
    <EmptyState
      icon={Compass}
      badgeLabel="404"
      title="Page not found"
      description="The route you requested does not exist in the Blanket Run foundation shell."
      action={
        <Link to="/">
          <Button variant="primary">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Return to Dashboard
          </Button>
        </Link>
      }
    />
  );
}
