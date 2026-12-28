import { ArrowRight, Code2, GitBranch, GitMerge, ShieldCheck, Terminal, Users, Zap } from 'lucide-react';
import { CHALLENGES } from '../data/challenges';
import { LESSONS, MODULES } from '../data/lessons';
import { openWorkspace, useRepoStore } from '../store/useRepoStore';
import { useProgressStore } from '../store/useProgressStore';
import { LiveDemo } from './LiveDemo';

function BranchArt() {
  return <svg className="branch-art" viewBox="0 0 1440 330" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    {['var(--purple)', 'var(--mint)', 'var(--orange)'].map((color, i) =>
      <g key={color} stroke={color} strokeWidth="2" fill="none">
        <path opacity=".6" d={[
          'M-10 70H98C160 70 148 144 212 144H285C342 144 336 88 395 88H465 M1050 238H1165C1220 238 1220 165 1285 165H1460',
          'M-10 215H135C190 215 191 144 250 144H420 M1000 105H1180C1240 105 1230 165 1290 165H1460',
          'M-10 215H75C130 215 124 273 180 273H350 M1100 105H1240C1310 105 1285 47 1360 47H1460'
        ][i]}/>
        {[[[87,70],[215,144],[1160,238],[1360,165]],[[58,215],[139,215],[298,144],[1170,105],[1295,165]],[[190,273],[1346,48]]][i].map(([x,y]) =>
          <g key={x}><circle cx={x} cy={y} r="8" fill="var(--surface)"/><circle cx={x} cy={y} r="3" fill={color}/></g>)}
      </g>)}
  </svg>;
}

export function LandingPage() {
  const { loadLesson, loadChallenge, activeLessonId } = useRepoStore();
  const completed = useProgressStore(s => s.completedLessons);
  const start = (id: string) => {
    openWorkspace('learn');
    if (activeLessonId !== id) loadLesson(id);
  };
  return (
    <main className="home flex-1 overflow-y-auto overflow-x-hidden">
      <div className="intro">
        <BranchArt/>
        <h1>Finally, understand <span>Git.</span></h1>
        <p>New to Git? Start with a guided lesson, one command at a time.<br className="hidden sm:block"/> Or try the live demo below. Your real files stay untouched.</p>
        <div className="hero-actions">
          <button onClick={() => start(completed.includes(activeLessonId)
            ? LESSONS.find(l => !completed.includes(l.id))?.id ?? activeLessonId : activeLessonId)}>
            {completed.length ? 'Continue Learning' : 'Start Learning'} <ArrowRight size={17}/>
          </button>
          <button onClick={() => openWorkspace('sandbox')}><Terminal size={17}/> Open Playground</button>
        </div>
      </div>
      <div className="home-content">
        <LiveDemo/>
      {/* Standout Features */}
      <section className="py-10 border-t border-slate-200 dark:border-[#2a303a]">
        <h2 className="text-xl font-semibold mb-6">Learn Git by doing, not memorizing</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: GitBranch,
              title: 'Visual Commit History',
              desc: 'Every command immediately updates the interactive commit graph, branches, tags, and HEAD.',
            },
            {
              icon: Code2,
              title: 'Visual File Movement',
              desc: 'See files move across Working Directory, Staging Area, and Repository snapshots.',
            },
            {
              icon: GitMerge,
              title: 'Realistic Conflict Resolution',
              desc: 'Practice resolving three-way merge conflicts safely with an interactive conflict editor.',
            },
            {
              icon: Users,
              title: 'Team Collaboration Simulator',
              desc: 'Switch between Alice, Bob, and your workspace to understand push rejections and Pull Requests.',
            },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="p-4 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] space-y-2"
              >
                <Icon className="w-5 h-5 text-blue-500" />
                <h3 className="font-semibold text-sm">{feat.title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{feat.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Curriculum Roadmap Preview & Featured Challenges */}
      <section className="py-10 border-t border-slate-200 dark:border-[#2a303a] grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div>
          <h2 className="text-xl font-semibold mb-4">10-Module Learning Roadmap</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {MODULES.map((m) => (
              <button
                onClick={() => {
                  const lessons = LESSONS.filter(l => l.moduleId === m.id);
                  start((lessons.find(l => !completed.includes(l.id)) ?? lessons[0]).id);
                }}
                key={m.id}
                className="text-left hover:ring-1 hover:ring-emerald-400 p-3 rounded-lg border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e]"
              >
                <div className="text-[11px] font-mono text-cyan-500">Module {m.order}</div>
                <div className="font-semibold text-sm">{m.title}</div>
                <p className="text-xs text-slate-500 mt-0.5">{m.description}</p>
              </button>
            ))}
          </div>
        </div>

        <div>
          <h2 className="text-xl font-semibold mb-4">Featured Real-World Challenges</h2>
          <div className="space-y-2.5">
            {CHALLENGES.slice(0, 5).map((ch) => (
              <button
                key={ch.id}
                onClick={() => {
                  openWorkspace('challenges');
                  loadChallenge(ch.id);
                }}
                className="w-full text-left p-3 rounded-lg border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] hover:border-purple-500/50 transition-colors flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-sm flex items-center gap-2">
                    <Zap className="w-3.5 h-3.5 text-purple-400" />
                    {ch.title}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{ch.scenario}</p>
                </div>
                <span className="text-xs font-mono text-purple-400 shrink-0">+{ch.xp} XP</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Open Source & FAQ */}
      <section className="py-10 border-t border-slate-200 dark:border-[#2a303a] grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] space-y-2.5">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            Open-Source & Free Forever
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Git Playground is MIT-licensed and runs completely inside your browser. No accounts, no
            paid APIs, and no OS commands are ever executed on your machine. Lessons and challenges
            are stored as declarative TypeScript modules so contributors can easily add new content.
          </p>
        </div>

        <div className="space-y-3 text-xs">
          <h2 className="text-base font-semibold">Frequently Asked Questions</h2>
          <div>
            <div className="font-semibold">Does this execute real OS commands on my computer?</div>
            <p className="text-slate-500">
              No. Every Git and shell command runs against an isolated in-memory virtual repository
              and virtual file system.
            </p>
          </div>
          <div>
            <div className="font-semibold">Can I solve lessons in multiple ways?</div>
            <p className="text-slate-500">
              Yes! Validators inspect your final repository state (commits, branches, staged files),
              so both `git switch -c` and `git checkout -b` are accepted.
            </p>
          </div>
        </div>
      </section>
      </div>
    </main>
  );
}
