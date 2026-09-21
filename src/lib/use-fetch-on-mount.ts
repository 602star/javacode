import { useEffect, useState } from "react";

/**
 * 后台列表页通用的「首屏 + 依赖变化时拉数据」hook。
 *
 * 把请求逻辑交给调用方（fetcher），本 hook 负责：
 * - 在 effect 内发起请求，避免在 effect 体内同步 setState（React Compiler 会报错）；
 * - 用 cancelled 标记丢弃过期响应，避免组件已卸载 / 筛选已变化时写入旧数据；
 * - 统一维护 loading 状态。
 *
 * 注意：fetcher 与 onData 必须是稳定引用（在组件内定义或包 useCallback），
 * 否则请把它们依赖的状态放进 deps，由 deps 驱动重新拉取。
 *
 * @param fetcher 拉取数据的函数
 * @param deps    依赖列表，变化时重新拉取（等同于 useEffect 依赖）
 * @param onData  拿到数据后的写入回调
 * @returns       loading 状态与手动 refresh
 */
export function useFetchOnMount<T>(
  fetcher: () => Promise<T>,
  deps: unknown[],
  onData: (data: T) => void
): { loading: boolean; refresh: () => void } {
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      setLoading(true);
      try {
        const data = await fetcher();
        // 请求返回前组件已卸载 / 依赖已变化，丢弃这次结果
        if (cancelled) return;
        onData(data);
      } catch {
        // 网络异常时保持原有数据，只结束 loading
        if (cancelled) return;
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    run();
    return () => {
      cancelled = true;
    };
    // fetcher / onData 由调用方保证引用稳定，这里由 deps 驱动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  // setTick 引用稳定，直接返回一个普通函数即可（无需 ref）
  const refresh = () => setTick((t) => t + 1);

  return { loading, refresh };
}