import { type UseCompletionOptions } from '@ai-sdk/react';

export function useFetchAICode(options: UseCompletionOptions) {
  return {
    complete: async (..._args: unknown[]) => {
      options.onError?.(new Error('AI 기능은 4단계에서 연결됩니다. 현재 외부 서버로 코드를 보내지 않습니다.'));
      return null;
    },
    completion: '',
    isLoading: false,
  };
}
