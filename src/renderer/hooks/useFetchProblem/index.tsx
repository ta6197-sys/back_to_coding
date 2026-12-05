import { useQuery } from '@tanstack/react-query';

export function useFetchProblem(problemNumber: string): { tierBase64: string | null; title: string } {
  const { data: solvedProblem, isError } = useQuery({
    queryKey: ['solved.ac', problemNumber],
    queryFn: async () => {
      const response = await window.electron.ipcRenderer.invoke('get-solved-tier', {
        data: { problemId: problemNumber },
      });
      if (!response) throw new Error('문제 정보를 불러오지 못했습니다.');
      return response.data;
    },
  });

  if (isError || !solvedProblem) {
    return {
      tierBase64: null,
      title: '',
    };
  }

  const { title, tierBase64 } = solvedProblem;

  return {
    tierBase64,
    title,
  };
}
