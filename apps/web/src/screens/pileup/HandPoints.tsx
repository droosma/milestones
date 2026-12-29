import { type GameResult, firstName } from '../../data/game';
import styles from '../ResultScreen.module.css';

/** The points that each player won in each hand. */
export function HandPoints({ hands, names }: { hands: GameResult['hands']; names: string[] }) {
  return (
    <table className={styles.hands}>
      <caption>Points per hand</caption>
      <thead>
        <tr>
          <th scope="col">Hand</th>
          {names.map((name, seat) => (
            <th scope="col" key={seat}>
              {firstName(name)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {hands.map((hand, index) => (
          <tr key={index}>
            <th scope="row">{index + 1}</th>
            {[hand.you, ...hand.opponents].map((points, seat) => (
              <td key={seat}>{points}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
