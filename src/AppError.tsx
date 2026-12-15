export default function AppError() {
  return (
    <main role="alert">
      <h1>Something went wrong</h1>
      <button
        type="button"
        onClick={() => {
          window.location.reload();
        }}
      >
        Retry
      </button>
    </main>
  );
}
