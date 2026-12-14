// Glossary terms for the Resources > Glossary page. Each entry is
// [term, definition, example]; the examples are fictional.
import { DEFAULT_PRESET_ID, levelOf } from '../data.js'

export const GLOSSARY = [
  ['Activities', 'The work your program does with its resources. Think classes, coaching sessions, visits and services.', 'A job-training program runs a weekly resume workshop.'],
  ['Outputs', levelOf(DEFAULT_PRESET_ID, 'L2').definition, 'Twenty-four participants finish all six budgeting workshops.'],
  ['Short-Term Outcomes', 'The first changes in people, such as new knowledge, skills or awareness. These happen soon after they take part.', 'First-time homebuyers learn how a mortgage works and what it costs.'],
  ['Longer-Term Outcomes', 'Lasting changes in behavior or situation that your program exists to create. Funders often ask about these.', 'Small business owners keep their books up to date and make steady profits.'],
  ['Community Outcomes', 'Changes across a whole neighborhood or community. Your program helps, but many others help too.', 'Fewer storefronts sit empty on the neighborhood\'s main street.'],
  ['Statement', 'One line in your model. It says something you do or a change you expect to see.', 'Residents join a block cleanup day.'],
  ['Connection', 'A link showing which earlier statements lead to this one. The diagram draws these links.', 'The resume workshop connects to "Participants write a strong resume."'],
  ['Indicator', 'A number that shows whether a change is happening. Pick one or two that you can really collect for each Output or Outcome.', 'Number of participants who open a savings account.'],
  ['Baseline', 'Where the number stands before your program starts. You compare later results against it.', 'Before the program, 10 of 50 owners kept monthly sales records.'],
  ['Target', 'The number you hope to reach, and by when.', '30 of 50 owners keep monthly sales records by December.'],
  ['Data Source', 'Where the information comes from, such as your own program records or a survey.', 'A sign-in sheet from each housing counseling session.'],
  ['Frequency', 'How often you collect the number.', 'Every quarter, count how many residents joined cleanup days.'],
]
