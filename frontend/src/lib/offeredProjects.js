// Which projects a picker offers — one rule for all the pickers (code analysis 6, F2-10): not the archived ones and not
// the structure of the organisation, which is a map as well but says who is who, not what to do. With `addBy` (the
// signed-in person) only the projects they may add a task to — under the goal, where a collaborator may too; the server
// refuses the others.
import { projectLevel, stepPermissions } from '@/lib/permissions';

export const offeredProjects = (maps, { addBy } = {}) => (maps || []).filter((m) => !m.archived && m.kind !== 'org'
  && (!addBy || stepPermissions({ level: projectLevel(m, addBy), apex: true }).addChild));
