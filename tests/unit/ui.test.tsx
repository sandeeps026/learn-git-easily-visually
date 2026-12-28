import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { EncyclopediaPage } from '../../src/pages/EncyclopediaPage';
import { ProgressPage } from '../../src/pages/ProgressPage';
import { TopNav } from '../../src/components/layout/TopNav';
import { FileExplorerPanel } from '../../src/components/files/FileExplorerPanel';
import { RepositoryInspector } from '../../src/components/layout/RepositoryInspector';
import { VisualExplainer } from '../../src/components/visualizer/VisualExplainer';
import { useRepoStore } from '../../src/store/useRepoStore';
import { getActiveRepo } from '../../src/engine';

describe('UI Components', () => {
  beforeEach(() => {
    useRepoStore.getState().loadLesson('m1-init');
  });

  it('renders TopNav with all primary sections and theme toggle', () => {
    render(<TopNav />);
    expect(screen.getByText('Git Playground')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Learn' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sandbox' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Challenges' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Team Sim' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Git Reference' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Progress' })).toBeInTheDocument();
  });

  it('creates files and folders in FileExplorerPanel without overwriting existing files', () => {
    render(<FileExplorerPanel />);
    const input = screen.getByLabelText('New file or folder path');

    fireEvent.change(input, { target: { value: 'src/notes.md' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create file' }));

    let repo = getActiveRepo(useRepoStore.getState().universe);
    expect(repo.workingTree['src/notes.md']).toBe('');

    const editor = screen.getByLabelText('Code editor for src/notes.md');
    fireEvent.change(editor, { target: { value: '# Notes' } });
    expect(getActiveRepo(useRepoStore.getState().universe).workingTree['src/notes.md']).toBe('# Notes');

    // Submitting the same file name again opens it without wiping '# Notes'
    fireEvent.change(input, { target: { value: 'src/notes.md' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create file' }));
    expect(getActiveRepo(useRepoStore.getState().universe).workingTree['src/notes.md']).toBe('# Notes');

    // Creating a folder
    fireEvent.change(input, { target: { value: 'assets' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create folder' }));
    repo = getActiveRepo(useRepoStore.getState().universe);
    expect(repo.emptyDirs).toContain('assets');
  });

  it('shows working directory files in RepositoryInspector even before git init', () => {
    render(<RepositoryInspector />);
    expect(screen.getByText('README.md')).toBeInTheDocument();
    expect(screen.getByText('index.html')).toBeInTheDocument();
  });

  it('searches and switches tabs in EncyclopediaPage', () => {
    render(<EncyclopediaPage />);
    expect(screen.getByText('Git Reference & Cheat Sheet')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Task Cheat Sheet' }));
    expect(screen.getByText('Undo my last commit (keep my code changes)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Command Comparisons' }));
    expect(screen.getByText('Merge vs Rebase')).toBeInTheDocument();
  });

  it('renders ProgressPage stats and achievements', () => {
    render(<ProgressPage />);
    expect(screen.getByText('Your Git Mastery Progress')).toBeInTheDocument();
    expect(screen.getByText('First Commit')).toBeInTheDocument();
    expect(screen.getByText('Commit Recovery Specialist')).toBeInTheDocument();
  });

  it('resolves multi-hunk conflicts independently in FileExplorerPanel and switches VisualExplainer labs', () => {
    useRepoStore.getState().loadTemplate('blank-web');
    useRepoStore.getState().updateWorkingFile(
      'multi.txt',
      [
        '<<<<<<< HEAD',
        'port=8080',
        '=======',
        'port=4000',
        '>>>>>>> feat',
        'env=prod',
        '<<<<<<< HEAD',
        'timeout=5',
        '=======',
        'timeout=10',
        '>>>>>>> feat',
      ].join('\n')
    );

    render(<FileExplorerPanel />);
    fireEvent.click(screen.getByText('multi.txt'));
    expect(screen.getByText(/2 merge conflicts detected/)).toBeInTheDocument();

    const acceptCurrentBtns = screen.getAllByRole('button', { name: /Accept Current/ });
    expect(acceptCurrentBtns).toHaveLength(2);
    fireEvent.click(acceptCurrentBtns[0]);
    expect(screen.getByText(/Merge conflict detected in multi\.txt/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Accept Incoming/ }));
    expect(getActiveRepo(useRepoStore.getState().universe).workingTree['multi.txt']).toBe(
      'port=8080\nenv=prod\ntimeout=10'
    );

    render(<VisualExplainer />);
    fireEvent.click(screen.getByRole('button', { name: /Reset Comparator/ }));
    fireEvent.click(screen.getByRole('button', { name: 'git reset --soft HEAD~1' }));
    expect(screen.getByText(/previous commit changes remain staged/)).toBeInTheDocument();
  });
});
